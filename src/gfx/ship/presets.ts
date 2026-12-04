// Ready-made ship designs (data only): the starter, the Bluecoat brig, Rook's galleon, and plain hulls for the shipyard.
import type { ShipDesign, PlacedPart } from '../../data/types';
import { HULLS } from '../../data/shipparts';

let uid = 0;
const P = (part: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedPart => ({ uid: part + '_' + ++uid, part, x, y, rot, hp: 100 });
const D = (id: string, name: string, hull: ShipDesign['hull'], parts: PlacedPart[], look: Partial<ShipDesign>): ShipDesign => ({
  id, name, hull, grid: { ...HULLS[hull].grid }, parts, sailColor: '#efe6d2', hullColor: '#b89a78', trimColor: '#3c5a6e', flag: 'flag_jolly', figurehead: 'none',
  hp: HULLS[hull].maxHp, maxHp: HULLS[hull].maxHp, damage: { sails: 0, railings: [], floors: [], fire: [], flooded: [], missing: [] }, ...look,
});

export const SHIP_PRESETS = {
  /** The Soggy Biscuit: Grandpa's patched dinghy-sloop. One mast, one swivel gun, a lot of optimism. */
  starter: D('soggy_biscuit', 'The Soggy Biscuit', 'dinghy', [P('helm', 1, 6), P('mast', 1, 3), P('swivel', 0, 1), P('barrels', 2, 5), P('lanterns', 0, 6)],
    { sailColor: '#e6d8b8', hullColor: '#c09a70', trimColor: '#4a7a96', flag: 'flag_biscuit', figurehead: 'gull', origin: 'start' }),
  /** Azure Admiralty brig: blue hull, white trim, six guns, two masts. */
  marine: D('admiralty_brig', 'HMS Punctual', 'brig', [P('helm', 2, 12), P('mast', 2, 4), P('mast', 2, 9), P('cannon', 0, 2), P('cannon', 4, 2), P('cannon', 0, 6), P('cannon', 4, 6),
    P('cannon', 0, 10), P('cannon', 4, 10), P('swivel', 0, 13), P('swivel', 4, 13), P('storage', 2, 6), P('lanterns', 1, 13), P('barrels', 3, 1)],
    { sailColor: '#f6f2ea', hullColor: '#4a6488', trimColor: '#ece4d0', flag: 'flag_admiralty', figurehead: 'whale' }),
  /** The Magpie's Due: Rook Marrowby's black-and-gold galleon. */
  magpie: D('magpies_due', 'The Magpie\'s Due', 'galleon', [P('helm', 3, 18), P('mast', 3, 4), P('mast', 3, 10), P('mast', 3, 15), P('cannon', 0, 2), P('cannon', 6, 2), P('cannon', 0, 6),
    P('cannon', 6, 6), P('cannon', 0, 12), P('cannon', 6, 12), P('long_nine', 0, 15), P('long_nine', 5, 15), P('swivel', 0, 19), P('swivel', 6, 19),
    P('storage', 2, 7), P('barrels', 4, 7), P('lanterns', 1, 19), P('lanterns', 5, 19), P('crane', 5, 9)],
    { sailColor: '#2e2a2c', hullColor: '#2a2624', trimColor: '#d4a64a', flag: 'flag_magpie', figurehead: 'bust', formerOwner: 'Rook Marrowby' }),
  dinghy: D('dinghy', 'Dinghy', 'dinghy', [P('helm', 1, 6), P('mast', 1, 3)], {}),
  sloop: D('sloop', 'Sloop', 'sloop', [P('helm', 2, 9), P('mast', 1, 4), P('cannon', 0, 5), P('cannon', 3, 5), P('barrels', 2, 1), P('lanterns', 3, 9)], {}),
  cutter: D('cutter', 'Admiralty Cutter', 'cutter', [P('helm', 2, 11), P('mast', 2, 5), P('cannon', 0, 3), P('cannon', 3, 3), P('cannon', 0, 8), P('cannon', 3, 8), P('lanterns', 1, 11)],
    { hullColor: '#506a8c', trimColor: '#e8e0cc', flag: 'flag_admiralty' }),
  brig: D('brig', 'Brig', 'brig', [P('helm', 2, 12), P('mast', 2, 4), P('mast', 2, 9), P('cannon', 0, 3), P('cannon', 4, 3), P('cannon', 0, 8), P('cannon', 4, 8), P('kitchen', 1, 6), P('hammocks', 3, 11)], {}),
  galleon: D('galleon', 'Galleon', 'galleon', [P('helm', 3, 18), P('mast', 3, 4), P('mast', 3, 10), P('mast', 3, 15), P('cannon', 0, 3), P('cannon', 6, 3), P('cannon', 0, 8), P('cannon', 6, 8),
    P('cannon', 0, 13), P('cannon', 6, 13), P('big_kitchen', 2, 6), P('giant_bunk', 3, 11), P('pen', 1, 11), P('training', 2, 1), P('sick_bay', 4, 15), P('workshop', 1, 15), P('lanterns', 3, 19)],
    { hullColor: '#a8835e', trimColor: '#6a2e24' }),
} satisfies Record<string, ShipDesign>;
export type ShipPresetId = keyof typeof SHIP_PRESETS;
