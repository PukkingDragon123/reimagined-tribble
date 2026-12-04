// Ported from OddWorld (automatic-disco src/world/plantArt.ts): only the Latin-binomial namer the design generator uses.
import type { Rand } from './rand';

const SYL_A = ['vel', 'mor', 'ath', 'sil', 'qua', 'ren', 'dor', 'ixi', 'pha', 'ul', 'zer', 'cly', 'ob', 'tam', 'ny', 'ker', 'lio', 'sap'];
const SYL_B = ['ora', 'ithe', 'ana', 'ulus', 'ia', 'ex', 'opsis', 'ella', 'antha', 'odon', 'aria', 'ium', 'ens', 'ifer'];
export function binomial(r: Rand) {
  const g = r.pick(SYL_A) + r.pick(['', r.pick(SYL_A)]) + r.pick(SYL_B);
  const s = r.pick(SYL_A) + r.pick(SYL_B);
  return g[0].toUpperCase() + g.slice(1) + ' ' + s;
}
