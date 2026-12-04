// Run flow between the menu, the Ledger King and the gameplay modes:
//   startVoyage(name)   new run -> prologue (fallback: combat 'prologue_wake', then sail / island)
//   resumeRun()         a loaded run (G) -> rewind if a death is pending, else where the run stands (island / sail)
//   fallToRewind()      the party fell: freeze the current frame and hand it to the Ledger King ('rewind' mode)
//   peekSuspended()     the suspended run as stored, without loading it (Continue poster)
import { modes, type Transition } from '../../core/modes';
import { G, setRun, meta, saveMeta } from '../../core/state';
import { save } from '../../core/save';
import { engine } from '../../core/engine';
import { newGame } from '../../game/newgame';
import type { RunState } from '../../data/types';

const RUN_KEY = 'saltcrown.run.v1';
/** The suspended run exactly as stored (no side effects; G is untouched). */
export function peekSuspended(): RunState | null {
  try { return JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); } catch { return null; }
}

const first = (...ids: string[]) => ids.find((id) => modes.has(id)) ?? null;

/** Where the current run (G) continues. */
export function resumeTarget(run: RunState | null = G): { id: string; params?: Record<string, unknown> } {
  if (!run) return { id: 'menu' };
  if (run.flags?.pendingRewind && modes.has('rewind')) return { id: 'rewind', params: { resumed: true } };
  const loc = run.location;
  if (loc?.kind === 'island') { const id = first('island', 'sail', 'sandbox'); if (id) return { id, params: { island: loc.id } }; }
  const id = first('sail', 'island', 'sandbox');
  if (id) return { id };
  return { id: 'menu' };
}

/** Continue the run in G (after save.resume() or save.rewindTo()). */
export async function resumeRun(transition: Transition = 'ink') {
  const t = resumeTarget();
  await modes.go(t.id, t.params, { transition });
}

/** Start a fresh voyage under this captain's name, then sail into the prologue. */
export async function startVoyage(name: string, transition: Transition = 'ink') {
  const run = newGame(name.trim() || 'Wren');
  setRun(run);
  meta.runs++; saveMeta();
  save.suspend();
  if (modes.has('prologue')) return modes.go('prologue', { fresh: true }, { transition });
  if (modes.has('combat')) return modes.go('combat', { enc: 'prologue_wake' }, { transition });
  return resumeRun(transition);
}

/** Grab what the canvas shows right after the next render (the drawing buffer is not preserved). */
export function grabFrame(maxW = 1280): Promise<HTMLCanvasElement | null> {
  return new Promise((res) => {
    let done = false;
    const off = engine.onUpdate(() => {
      off();
      queueMicrotask(() => {
        if (done) return; done = true;
        try {
          const src = engine.renderer.domElement, k = Math.min(1, maxW / src.width);
          const c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
          c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
          res(c);
        } catch { res(null); }
      });
    });
    setTimeout(() => { if (!done) { done = true; res(null); } }, 500);
  });
}

/**
 * The party fell. Freezes this frame, marks the run as awaiting the Ledger King (so a quit/reload returns to him)
 * and cuts to 'rewind', which drains the frozen frame to ink. Call from any gameplay mode.
 */
export async function fallToRewind(params: { cause?: string; where?: string } = {}) {
  if (!modes.has('rewind')) { console.warn('[menu] no rewind mode'); return; }
  if (G) { G.flags.pendingRewind = true; save.suspend(); }
  const frame = await grabFrame();
  await modes.go('rewind', { ...params, frame }, { transition: 'cut' });
}
