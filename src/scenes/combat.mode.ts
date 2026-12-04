// Mode 'combat': runs one battle and hands back. modes.go('combat', { enc: 'boarding_pirates', ret: 'sail', retParams })
// -> on the end: modes.go(ret, { ...retParams, battle: BattleResult }); a defeat goes to 'rewind' when it exists.
import * as THREE from 'three';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { pauseMenu } from '../ui';
import { startBattle, ENCOUNTERS, type Battle, type BattleResult } from '../combat';

export const MODE_ID = 'combat';

export interface CombatParams { enc?: string; seed?: number | string; ret?: string; retParams?: Record<string, unknown>; autoplay?: boolean | string }

class CombatMode implements Mode {
  scene = new THREE.Scene();
  camera: THREE.Camera = new THREE.PerspectiveCamera();
  battle: Battle | null = null;
  private gen = 0;

  async enter(p: CombatParams = {}) {
    const gen = ++this.gen;
    const enc = p.enc ?? 'boarding_pirates';
    const b = await startBattle(enc, {
      seed: p.seed != null ? +p.seed : undefined, autoplay: p.autoplay === true || p.autoplay === '1', drive: false,
      onEnd: (r) => this.done(r, p),
    });
    if (gen !== this.gen) { b.dispose(); return; }
    this.battle = b; this.scene = b.scene; this.camera = b.camera; engine.view(b.scene, b.camera);
  }

  private done(r: BattleResult, p: CombatParams) {
    // a training bout you cannot really lose (lose: 'never', the prologue) just goes again; a real defeat is the Ledger King's
    if (r.outcome === 'lose' && ENCOUNTERS[r.encounter]?.lose === 'never') { modes.go(MODE_ID, p, { transition: 'ink' }); return; }
    if (r.outcome === 'lose' && modes.has('rewind')) { modes.go('rewind', { from: 'combat', battle: r }, { transition: 'ink' }); return; }
    const ret = p.ret && modes.has(p.ret) ? p.ret : modes.has('sail') ? 'sail' : 'menu';
    modes.go(ret, { ...(p.retParams ?? {}), battle: r }, { transition: 'fade' });
  }

  update(dt: number, realDt: number) {
    if (this.battle ? this.battle.pausePoll() : pauseMenu.poll()) return;
    this.battle?.update(dt, realDt);
  }

  exit() { this.gen++; this.battle?.dispose(); this.battle = null; }
}

export default () => new CombatMode();
