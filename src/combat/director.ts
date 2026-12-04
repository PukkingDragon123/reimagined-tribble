// Cutscene / tutorial director for a running Battle (battle.director). Everything is awaitable:
//   const d = battle.director;
//   d.cinematic(true); await d.say([{ who: 'wake', text: 'One honest hit, sprout.' }]); d.cinematic(false);
//   d.prompt('Dodge the shove', ['dodge']); await d.once('dodged'); d.prompt(null);
//   await d.until(() => wake.hp < wake.maxHp, 30);  d.end('win');
import * as THREE from 'three';
import { engine } from '../core/engine';
import type { Action, Glyph } from '../core/input';
import { dialogue, type DialogueResult } from '../ui';
import type { DialogueLine } from '../data/types';
import type { FoeSpec } from '../data/encounters';
import type { Battle } from './battle';
import { ENV } from '../gfx/sky';
import type { Unit, SimEvent, Outcome, OrderKind } from './sim/types';
import { castSkill, foeSkill } from './sim/skills';
import { SKILLS } from '../data/skills';

type EvType = SimEvent['type'];
type EvOf<T extends EvType> = Extract<SimEvent, { type: T }>;
interface Waiter { pred: () => boolean; res: (ok: boolean) => void; until: number }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Director {
  /** a script is running */
  running = false;
  /** real seconds since the battle started */
  t = 0;
  private waiters: Waiter[] = [];
  private subs = new Map<string, Set<(e: SimEvent) => void>>();

  constructor(private b: Battle) {}

  // ---------------------------------------------------------------- time
  /** battle calls this every frame (real time) */
  update(realDt: number) {
    this.t += realDt;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i]; let ok = false;
      try { ok = w.pred(); } catch (e) { console.error('[director] until', e); ok = true; }
      if (ok || this.t >= w.until || this.b.disposed) { this.waiters.splice(i, 1); w.res(ok); }
    }
  }
  /** resolves true when pred() holds, false on timeout (real seconds) */
  until(pred: () => boolean, timeout = Infinity): Promise<boolean> { return new Promise((res) => this.waiters.push({ pred, res, until: this.t + timeout })); }
  /** wait real seconds (cutscenes run while the sim is paused) */
  wait(sec: number): Promise<boolean> { const t1 = this.t + sec; return this.until(() => this.t >= t1); }
  /** wait battle seconds (stops in pauses / hitstop, slows in slow-mo) */
  waitGame(sec: number): Promise<boolean> { const sim = this.b.sim; const t1 = sim.t + sec; return this.until(() => sim.t >= t1); }

  // ---------------------------------------------------------------- sim events
  /** battle forwards every sim event here before the presenter consumes it */
  dispatch(e: SimEvent) { const s = this.subs.get(e.type); if (s) for (const f of s) { try { f(e); } catch (err) { console.error('[director] on', e.type, err); } } const a = this.subs.get('*'); if (a) for (const f of a) f(e); }
  on<T extends EvType>(type: T | '*', fn: (e: EvOf<T>) => void): () => void {
    let s = this.subs.get(type); if (!s) { s = new Set(); this.subs.set(type, s); }
    s.add(fn as (e: SimEvent) => void); return () => { s!.delete(fn as (e: SimEvent) => void); };
  }
  /** next event of a type (optionally matching), or null after timeout seconds */
  once<T extends EvType>(type: T, match?: (e: EvOf<T>) => boolean, timeout = Infinity): Promise<EvOf<T> | null> {
    return new Promise((res) => {
      let got: EvOf<T> | null = null;
      const off = this.on(type, (e) => { if (!got && (!match || match(e))) got = e; });
      this.until(() => !!got, timeout).then(() => { off(); res(got); });
    });
  }

  // ---------------------------------------------------------------- the stage
  pause(on = true) { this.b.sim.paused = on; }
  /** player control on / off (cutscenes) */
  player(on: boolean) { const cap = this.b.sim.captain; this.b.player.enabled = on; if (!on && cap) { const I = cap.intent; I.move.set(0, 0, 0); I.attack = false; I.block = false; I.target = null; I.point = null; } }
  hud(on: boolean) { this.b.hud?.hide(!on); this.b.showHand(on); }
  /** letterbox + no HUD + no player control */
  cinematic(on: boolean) { engine.letterbox(on); this.hud(!on); this.player(!on); }
  slowmo(scale: number, dur: number) { engine.slowmo(scale, dur); }
  shake(amount: number, decay = 4) { engine.shake(amount, decay); }
  flash(color = 0xffffff, alpha = 0.6) { engine.flash(color, alpha); }

  // ---------------------------------------------------------------- camera
  /** scripted camera: blend to pos looking at look over t seconds */
  shot(pos: THREE.Vector3, look: THREE.Vector3, o: { fov?: number; t?: number } = {}) { this.b.cam.setShot({ pos: pos.clone(), look: look.clone(), fov: o.fov, t: o.t ?? 1.2 }); }
  /** frame one or more units. Without a yaw: a two-shot goes side-on; the side (and a 3/4 nudge) is picked so the
   *  camera does not stare into a low sun (a wall of glowing fog) and no tree, hut or mast stands in between. The
   *  distance backs off until everyone fits across the frame. */
  frame(units: Unit | Unit[], o: { dist?: number; height?: number; yaw?: number; t?: number; fov?: number; lift?: number } = {}) {
    const list = Array.isArray(units) ? units : [units]; if (!list.length) return;
    const pts = list.map((u) => this.b.stage.toVisual(u.region, u.pos, V()));
    const c = V(); for (const p of pts) c.add(p); c.divideScalar(list.length); c.y += 1.2;
    const fov = o.fov ?? 34; let d = o.dist ?? (list.length > 1 ? 7.5 : 5); const hgt = o.height ?? 2.2;
    if (pts.length > 1) {
      let half = 0; for (const p of pts) half = Math.max(half, Math.hypot(p.x - c.x, p.z - c.z));
      const tanH = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.max(1, this.b.cam.cam.aspect || 16 / 9);
      d = Math.max(d, (half + 1.3) / tanH);
    }
    let yaw = o.yaw ?? this.b.cam.yaw;
    if (o.yaw == null) {
      const L = ENV.uLightDir.value; const glare = (y: number) => -(Math.sin(y) * L.x + Math.cos(y) * L.z);
      const sim = this.b.sim; const cs = V(); for (const u of list) cs.add(u.pos); cs.divideScalar(list.length);
      const blocked = (y: number) => { // tall obstacles between the subjects and the camera (sim space)
        let n = 0; const sx = Math.sin(y), sz = Math.cos(y);
        for (const ob of sim.arena.obstacles) {
          if (ob.h < 1.4) continue;
          const ox = ob.x - cs.x, oz = ob.z - cs.z; const t = ox * sx + oz * sz; if (t < 0.8 || t > d + 0.6) continue;
          const rr = (ob.box ? Math.max(ob.hx, ob.hz) : ob.r) + 0.45; const px = ox - sx * t, pz = oz - sz * t;
          if (px * px + pz * pz < rr * rr) n++;
        }
        return n;
      };
      const base = pts.length === 2 ? Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z) + Math.PI / 2 : yaw;
      const offs = pts.length === 2 ? [0, Math.PI, 0.45, -0.45, Math.PI + 0.45, Math.PI - 0.45] : [0, 0.6, -0.6, 1.2, -1.2, Math.PI];
      let best = Infinity;
      for (const k of offs) {
        const y = base + k; const g = glare(y);
        const score = Math.max(0, g) * 2.5 + g * 0.3 + blocked(y) * 1.6 + (pts.length === 2 ? (k % Math.PI !== 0 ? 0.2 : 0) : Math.abs(k) * 0.12);
        if (score < best) { best = score; yaw = y; }
      }
    }
    // aim a little below the faces: they sit in the upper frame, clear of the dialogue box, with the ground under them
    const look = V(c.x, c.y - (o.lift ?? 0.75), c.z);
    this.shot(V(c.x + Math.sin(yaw) * d, c.y + hgt, c.z + Math.cos(yaw) * d), look, { t: o.t ?? 1.2, fov });
  }
  /** teleport a unit (set-up beats before the first shot): position, region, ground height; false over water */
  place(u: Unit, p: THREE.Vector3): boolean {
    const A = this.b.sim.arena; const r = A.regionAt(p.x, p.z); if (r < 0) return false;
    u.pos.set(p.x, A.heightAt(r, p.x, p.z), p.z); u.region = r; u.vel.set(0, 0, 0); u.home.copy(u.pos); return true;
  }
  /** back to the gameplay camera (it eases home) */
  freeCam() { this.b.cam.setShot(null); }

  // ---------------------------------------------------------------- talk + prompts
  /** dialogue box (pauses the fight by default) */
  async say(lines: DialogueLine[] | DialogueLine, o: { pause?: boolean; anim?: boolean } = {}): Promise<DialogueResult> {
    const L = Array.isArray(lines) ? lines : [lines]; const pause = o.pause !== false;
    const was = this.b.sim.paused; if (pause) this.pause(true);
    try {
      return await dialogue.play(L, { onLine: (line) => { const u = this.who(line.who); if (u && line.anim) this.anim(u, line.anim); if (u && line.mood) this.b.presenter.body(u).expression(line.mood, 2.5); } });
    } finally { if (pause) this.pause(was); }
  }
  /** the unit a dialogue speaker id refers to (cap / captain / crew id / foe id) */
  who(id: string): Unit | null {
    const sim = this.b.sim;
    if (id === 'cap' || id === 'captain') return sim.captain;
    return sim.units.find((u) => u.crewId === id || u.foeId === id || (id === 'wake' && u.foeId === 'grandpa_wake') || (id === 'dumpling' && u.kind === 'companion')) ?? null;
  }
  /** tutorial prompt with live input glyphs (null clears) */
  prompt(text: string | null, actions: (Action | Glyph)[] = []) { this.b.hud?.tutorial(text, actions); }
  bark(u: Unit, text: string) { this.b.presenter.bark(u, text); }
  callout(text: string) { this.b.hud?.callout(text, 'wave'); }

  // ---------------------------------------------------------------- puppetry
  /** take a unit off its AI (script) or hand it back ('ai'; the captain goes back to 'player') */
  control(u: Unit, mode: 'script' | 'ai' | 'player') { u.ctl = mode; const I = u.intent; I.move.set(0, 0, 0); I.attack = false; I.target = null; I.point = null; I.block = false; }
  release(u: Unit) { this.control(u, u === this.b.sim.captain && !this.b.sim.autoplay ? 'player' : 'ai'); }
  /** walk a unit to a point (script control); resolves when there (or false on timeout) */
  moveTo(u: Unit, p: THREE.Vector3, timeout = 8): Promise<boolean> {
    if (u.ctl === 'ai') this.control(u, 'script');
    u.intent.point = p.clone(); u.intent.target = null;
    return this.until(() => !u.intent.point || Math.hypot(u.pos.x - p.x, u.pos.z - p.z) < 0.45, timeout);
  }
  /** script attack-move on a target */
  attack(u: Unit, t: Unit | null) { if (u.ctl === 'ai') this.control(u, 'script'); u.intent.target = t; }
  face(u: Unit, t: Unit | THREE.Vector3) { const p = t instanceof THREE.Vector3 ? t : t.pos; u.facing = Math.atan2(p.x - u.pos.x, p.z - u.pos.z); }
  /** play an animation on a body (emotes, cheer, laugh, point...) */
  anim(u: Unit, name: string, o: { speed?: number; loop?: boolean } = {}) { this.b.presenter.body(u).play(name, o); }
  /** cast a crew card or a foe special now (no energy cost) */
  cast(u: Unit, id: string, target: Unit | null = null, point: THREE.Vector3 | null = null): boolean {
    if (SKILLS[id]) return castSkill(this.b.sim, u, id, target, point ?? target?.pos.clone() ?? u.pos.clone());
    u.cds[id] = 0; return foeSkill(this.b.sim, u, id, target);
  }
  order(u: Unit, kind: OrderKind, target: Unit | null = null, point: THREE.Vector3 | null = null) { this.b.sim.command(u, kind, target, point); }
  /** spawn foes now (FoeSpec: foe id, n, side, at [x, z] from the side's centre, level) */
  spawn(specs: FoeSpec[] | FoeSpec): Unit[] { const S = Array.isArray(specs) ? specs : [specs]; const us = this.b.sim.spawnGroup(S, false); for (const u of us) this.b.presenter.body(u); return us; }
  /** captain energy: fill (and regen rate multiplier) */
  energy(fill?: number, rate?: number) { const cap = this.b.sim.captain; if (cap && fill != null) cap.energy = Math.min(cap.maxEnergy, fill); if (rate != null) this.b.sim.energyRate = rate; }
  /** finish the battle now */
  end(outcome: Outcome) { this.b.sim.end(outcome); }
}
