// Save posters (the Ledger King's pages) + the live-run suspend slot.
// Rules: saving happens only at physical save zones (ports, shrines, safe rooms, special islands).
// Rewinding to a poster tears it. A torn poster can be repaired once (stitched scar). Torn again = permanent tear.
// Rewinding to a torn poster costs extra (the torn strip is lost: gold/cargo/temporary upgrades).
import type { SavePoster, RunState } from '../data/types';
import { G, setRun, syncRng, meta, saveMeta, computePower, bus } from './state';

const KEY = 'saltcrown.posters.v1';
const RUN_KEY = 'saltcrown.run.v1';
const MAX = 10;

function readAll(): SavePoster[] { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
function writeAll(p: SavePoster[]) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); }
  catch { // quota: drop thumbnails of oldest posters first
    for (const x of p.slice().reverse()) { if (x.thumb) { x.thumb = undefined; try { localStorage.setItem(KEY, JSON.stringify(p)); return; } catch { /* keep trimming */ } } }
  }
}
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

export const save = {
  list(): SavePoster[] { return readAll().sort((a, b) => b.created - a.created); },
  /** Pin a new poster at a save zone. thumb = dataURL from engine.snapshot(). */
  makePoster(label: string, locationName: string, thumb?: string): SavePoster {
    syncRng(); computePower();
    const p: SavePoster = {
      id: 'p' + Date.now().toString(36), created: Date.now(), label, locationName,
      captainName: G.captain.name, crewNames: G.crew.filter((c) => !c.dead).map((c) => c.name), shipName: G.ship.name,
      bounty: G.bounty, power: G.power, day: G.day, gold: G.gold, thumb, tear: 0, repaired: false, snapshot: clone(G),
    };
    const all = readAll(); all.push(p);
    all.sort((a, b) => b.created - a.created);
    writeAll(all.slice(0, MAX));
    this.suspend();
    bus.emit('save', p);
    return p;
  },
  /** Restore a poster. Returns what was lost by the tear (for the rewind cutscene). */
  rewindTo(id: string): { lostGold: number; lostCargo: number; tearBefore: number } {
    const all = readAll(); const p = all.find((x) => x.id === id);
    if (!p) throw new Error('poster missing');
    const s: RunState = clone(p.snapshot);
    const tearBefore = p.tear;
    let lostGold = 0, lostCargo = 0;
    if (p.tear > 0) { // the torn strip of the page is gone
      lostGold = Math.round(s.gold * 0.3); s.gold -= lostGold;
      lostCargo = s.cargo.reduce((a, c) => a + c.qty, 0); s.cargo = s.cargo.filter((_, i) => i % 2 === 0);
      lostCargo -= s.cargo.reduce((a, c) => a + c.qty, 0);
    }
    p.tear = p.tear === 0 ? 1 : 2; // using a page tears it
    if (p.repaired) p.tear = 2;
    s.stats.rewinds++;
    writeAll(all);
    meta.rewinds++; saveMeta();
    setRun(s);
    this.suspend();
    return { lostGold, lostCargo, tearBefore };
  },
  canRepair(p: SavePoster) { return p.tear === 1 && !p.repaired; },
  repair(id: string) {
    const all = readAll(); const p = all.find((x) => x.id === id);
    if (!p || !this.canRepair(p)) return false;
    p.tear = 0; p.repaired = true; writeAll(all); return true;
  },
  remove(id: string) { writeAll(readAll().filter((x) => x.id !== id)); },
  /** Live-run slot so quitting never loses the session ("Continue"). */
  suspend() { if (G) { syncRng(); try { localStorage.setItem(RUN_KEY, JSON.stringify(G)); } catch { /* */ } } },
  hasSuspended() { return !!localStorage.getItem(RUN_KEY); },
  resume(): boolean { try { const s = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); if (!s) return false; setRun(s); return true; } catch { return false; } },
  clearRun() { localStorage.removeItem(RUN_KEY); },
  wipeAll() { localStorage.removeItem(KEY); localStorage.removeItem(RUN_KEY); },
};
