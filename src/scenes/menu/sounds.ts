// Extra recorded sounds for the menu / codex / rewind scenes (CC0, copied from the owner's Limbo Phobia audio set;
// see art/menu/CREDITS.md). Registered into the shared SOUNDS table at import time so `audio.sfx(id)` finds them.
import { SOUNDS } from '../../data/sounds';

const S = './models/menu/sfx/';
const f = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${S}${name}_${i + 1}.mp3`);

const EXTRA: Record<string, { files: string[]; vol?: number; pitchVar?: number; minGap?: number; bus?: 'sfx' | 'voice' | 'ambience' | 'music' }> = {
  /** a sheet ripping (ledger pages, posters) */
  paper_tear: { files: f('paper_tear', 4), vol: 0.85, pitchVar: 0.08, minGap: 0.08 },
  /** a dry nib dragged over paper (the quill signing) */
  quill_scratch: { files: f('quill_scratch', 1), vol: 0.3, pitchVar: 0.18, minGap: 0.07 },
  /** the Ledger King's breathy whisper under his lines */
  king_whisper: { files: f('king_whisper', 4), vol: 0.5, pitchVar: 0.06, minGap: 0.2, bus: 'voice' },
  /** the heavy ledger opening / closing / leafing */
  ledger_book: { files: f('ledger_book', 4), vol: 0.7, pitchVar: 0.06, minGap: 0.12 },
  /** wings beating past */
  wing_flutter: { files: f('wing_flutter', 1), vol: 0.45, pitchVar: 0.12, minGap: 0.5 },
  /** a long low creak (the lantern swinging, the stone settling) */
  creak_long: { files: f('creak_long', 1), vol: 0.35, pitchVar: 0.1, minGap: 2 },
  /** dark drone swells (ink floods, the world freezing) */
  ink_dark: { files: f('ink_dark', 3), vol: 0.7, pitchVar: 0.04, minGap: 0.8 },
};

let done = false;
/** idempotent: add the menu sounds to SOUNDS (never overrides an id someone else registered) */
export function registerMenuSounds() {
  if (done) return; done = true;
  for (const [id, def] of Object.entries(EXTRA)) if (!SOUNDS[id]) SOUNDS[id] = def;
}
registerMenuSounds();
