// Dev lab: #dev=combatlab&enc=<encounter id>&k=v   (crew=<ids> / dumpling=0 / seed come from devRun)
//   auto=1      the captain fights on AI too          hud=0      no HUD
//   zoom=<m>    camera distance (9..36)                yaw=<rad>  camera yaw
//   freeze=<s>  pause the sim after s battle seconds (stills)   slow=<k>  time scale (0.1..1)
//   loop=1      restart when it ends (default 1)       script=0   skip the encounter's director script
//   ff=<k>      fast-forward the sim k x (headless screenshots: SwiftShader runs ~3 fps)
//   warp=<s>    run the whole battle (sim + presenter + HUD, no rendering) s seconds ahead on load
// Keys: N next encounter · B previous · K defeat all foes · H toggle HUD · T toggle autoplay captain.
// window.__combat = { battle, sim, cards, director, restart(enc?), next(d) }
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { pauseMenu, toast } from '../../ui';
import { startBattle, type Battle, ENCOUNTER_IDS } from '../../combat';

export const MODE_ID = 'combatlab';

type P = Record<string, string | undefined>;

class CombatLab implements Mode {
  scene = new THREE.Scene();
  camera: THREE.Camera = new THREE.PerspectiveCamera();
  battle: Battle | null = null;
  private p: P = {}; private enc = 'boarding_pirates'; private gen = 0; private froze = false;

  async enter(p: P = {}) { this.p = p; this.enc = p.enc && ENCOUNTER_IDS.includes(p.enc) ? p.enc : 'boarding_pirates'; await this.load(this.enc); }

  private async load(enc: string) {
    const gen = ++this.gen; this.battle?.dispose(); this.battle = null; this.froze = false;
    const p = this.p; this.enc = enc;
    const b = await startBattle(enc, {
      seed: p.seed ? +p.seed : undefined, autoplay: p.auto === '1', drive: false, hud: p.hud !== '0',
      script: p.script === '0' ? null : undefined,
      onEnd: () => { if (p.loop !== '0' && gen === this.gen) setTimeout(() => gen === this.gen && this.load(this.enc), 300); },
    });
    if (gen !== this.gen) { b.dispose(); return; }
    this.battle = b; this.scene = b.scene; this.camera = b.camera; engine.view(b.scene, b.camera);
    if (p.zoom) b.cam.dist = Math.max(b.cam.minD, Math.min(b.cam.maxD, +p.zoom));
    if (p.yaw) b.cam.yaw = +p.yaw;
    if (p.zoom || p.yaw) b.cam.snap(b.cam.focus);
    if (p.warp) { const n = Math.round(Math.min(120, +p.warp) * 30); for (let i = 0; i < n && !b.sim.outcome && gen === this.gen; i++) b.update(1 / 30, 1 / 30); }
    const w = window as unknown as { __combat: unknown };
    w.__combat = { battle: b, sim: b.sim, cards: b.cards, director: b.director, presenter: b.presenter, restart: (e?: string) => this.load(e ?? this.enc), next: (d = 1) => this.step(d) };
  }
  private step(d: number) { const i = ENCOUNTER_IDS.indexOf(this.enc); const n = ENCOUNTER_IDS[(i + d + ENCOUNTER_IDS.length) % ENCOUNTER_IDS.length]; toast(n, 'info'); this.load(n); }

  update(dt: number, realDt: number) {
    if (this.battle ? this.battle.pausePoll() : pauseMenu.poll()) return;
    const b = this.battle; if (!b) return;
    if (input.key('KeyN')) { this.step(1); return; }
    if (input.key('KeyB')) { this.step(-1); return; }
    if (input.key('KeyK')) for (const u of b.sim.units) if (u.alive && u.team === 1) b.sim.hit(null, u, { dmg: 99999, blockable: false, noCrit: true, kind: 'blunt' });
    if (input.key('KeyH')) b.hud?.hide(!b.hud.root.classList.contains('hidden'));
    if (input.key('KeyT')) { const c = b.sim.captain; if (c) { c.ctl = c.ctl === 'ai' ? 'player' : 'ai'; toast(c.ctl === 'ai' ? 'Captain on autopilot' : 'You have the helm', 'info'); } }
    const sc = this.p.slow ? Math.max(0.05, Math.min(1, +this.p.slow)) : 1;
    if (this.p.freeze && !this.froze && b.sim.t >= +this.p.freeze) { this.froze = true; b.sim.paused = true; }
    const ff = this.p.ff ? Math.max(1, Math.min(8, +this.p.ff | 0)) : 1;
    if (!this.froze) for (let i = 1; i < ff; i++) b.sim.step(dt * sc);
    b.update(this.froze ? 0 : dt * sc, realDt);
  }

  exit() { this.gen++; this.battle?.dispose(); this.battle = null; }
}

export default () => new CombatLab();
