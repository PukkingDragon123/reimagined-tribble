// Lead glue: dialogue speaker portraits come from the CHARS portrait studio (it caches per look + options).
// Speakers without a human look (narrator, ledger, dumpling, crowd...) fall back to the dialogue's own silhouette.
import { dialogue } from '../ui';
import { portrait } from '../chars/portrait';
import { GRANDPA_WAKE, ROOK_MARROWBY, HESPER_VANE } from '../chars/presets';
import { G } from '../core/state';
import type { CharLook } from '../data/types';

const EXPRESSIONS = new Set(['neutral', 'smile', 'happy', 'grin', 'surprised', 'sad', 'angry', 'sleepy', 'pain', 'fear', 'think', 'wink', 'cool', 'dead']);
const FIXED: Record<string, CharLook> = { wake: GRANDPA_WAKE, rook: ROOK_MARROWBY, hesper: HESPER_VANE };

function lookFor(who: string): CharLook | null {
  if (FIXED[who]) return FIXED[who];
  if (!G) return null;
  if (who === 'cap' || who === 'captain') return G.captain?.look ?? null;
  return G.crew?.find((m) => m.id === who)?.look ?? null;
}

export function installPortraits() {
  dialogue.portraits = (who, mood) => {
    const look = lookFor(who);
    if (!look) return null;
    return portrait(look, { pose: 'head', expression: mood && EXPRESSIONS.has(mood) ? mood : 'neutral', size: 256, bg: null });
  };
}
