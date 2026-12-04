// Run state (G), permanent meta state, and the event bus.
import type { RunState, MetaState, CrewMember } from '../data/types';
import { Rng } from './util';

type Handler = (...a: any[]) => void;
class Bus {
  private h = new Map<string, Set<Handler>>();
  on(ev: string, f: Handler) { if (!this.h.has(ev)) this.h.set(ev, new Set()); this.h.get(ev)!.add(f); return () => this.h.get(ev)?.delete(f); }
  emit(ev: string, ...a: any[]) { this.h.get(ev)?.forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); }
}
/** Events: 'mode', 'gold'(delta), 'bounty'(delta), 'crew'(), 'ship'(), 'toast'(text, kind), 'save'(), 'codex'(id), 'death'(crewId) ... */
export const bus = new Bus();

/** The live run. Replaced wholesale on new game / rewind. */
export let G: RunState = null as any;
export const rng = new Rng(1);
export function setRun(s: RunState) { G = s; rng.s = s.rngState >>> 0; bus.emit('run'); }
/** Persist rng position into state before snapshotting. */
export function syncRng() { if (G) G.rngState = rng.s; }

const META_KEY = 'saltcrown.meta.v1';
export const meta: MetaState = { unlocks: [], codex: [], endings: [], bestBounty: 0, runs: 0, rewinds: 0 };
try { Object.assign(meta, JSON.parse(localStorage.getItem(META_KEY) || '{}')); } catch { /* fresh */ }
export function saveMeta() { localStorage.setItem(META_KEY, JSON.stringify(meta)); }
/** Permanent codex unlock (survives rewinds). */
export function unlockCodex(id: string) { if (!meta.codex.includes(id)) { meta.codex.push(id); saveMeta(); bus.emit('codex', id); } }
export function unlock(id: string) { if (!meta.unlocks.includes(id)) { meta.unlocks.push(id); saveMeta(); } }

// ---- convenience mutators (emit events for HUD) ----
export function addGold(n: number) { G.gold = Math.max(0, G.gold + n); bus.emit('gold', n); }
export function addBounty(n: number) { G.bounty = Math.max(0, G.bounty + n); meta.bestBounty = Math.max(meta.bestBounty, G.bounty); saveMeta(); bus.emit('bounty', n); }
export function toast(text: string, kind: 'info' | 'good' | 'bad' | 'gold' | 'bounty' | 'codex' = 'info') { bus.emit('toast', text, kind); }
export function allCrew(): CrewMember[] { return G ? [G.captain, ...G.crew.filter((c) => !c.dead)] : []; }
export function flag(k: string, v?: number | string | boolean) { if (v !== undefined) G.flags[k] = v; return G.flags[k]; }
export function invAdd(id: string, qty = 1, where: 'inventory' | 'cargo' = 'inventory') {
  const list = G[where]; const s = list.find((x) => x.id === id);
  if (s) s.qty += qty; else list.push({ id, qty });
  for (let i = list.length - 1; i >= 0; i--) if (list[i].qty <= 0) list.splice(i, 1);
}
export function invCount(id: string, where: 'inventory' | 'cargo' = 'inventory') { return G[where].find((x) => x.id === id)?.qty || 0; }
/** Combat power estimate shown on posters/HUD. */
export function computePower() {
  if (!G) return 0;
  const crew = allCrew();
  const p = crew.reduce((a, c) => a + c.level * 10 + c.maxHp * 0.2 + (c.stats.str + c.stats.agi + c.stats.grit) * 2, 0)
    + G.companions.reduce((a, c) => a + c.level * 8, 0) + G.fleet.length * 40 + (G.ship.maxHp * 0.1);
  G.power = Math.round(p);
  return G.power;
}
