// Island economy: per-island supply / demand on top of ITEMS base values, a slow daily drift, and saturation
// (buying the shelf bare raises the price, dumping a glut lowers it; both recover a little every day).
// Pure functions over plain data: src/land/state.ts keeps the per-island saturation in the run (G.flags.__land).
import type { ItemDef, ItemKind } from './types';
import { ITEMS } from './items';

/** price multiplier per item kind and per item id (id wins). < 1 = cheap here (they make it), > 1 = dear (they want it). */
export interface Market { kind?: Partial<Record<ItemKind, number>>; item?: Record<string, number>; /** sell-side spread (what they pay: base x this) */ spread?: number }
export const MARKETS: Record<string, Market> = {
  mercy_rock: { kind: { food: 0.9 }, item: { turnip: 0.6, pickled_eggs: 0.8 }, spread: 0.45 },
  port_brindle: {
    kind: { cargo: 1.1, food: 1.0, weapon: 1.0, armor: 1.05, toy: 0.9, candy: 0.85, material: 1.0, treasure: 1.15 },
    item: { spice: 1.45, silk: 1.2, grog: 0.85, coffee: 1.25, pearls: 1.1, salted_fish: 0.8, hardtack: 0.9, turnip: 1.4, snapjaw: 0.9 },
    spread: 0.55,
  },
  clawhold: { kind: { weapon: 1.2, armor: 1.25, medicine: 1.4, food: 1.2 }, item: { grog: 1.6, jerky: 1.4 }, spread: 0.5 },
  mossjaw: { kind: { treasure: 0.8, cargo: 1.2 }, item: { silk: 0.7, lamp_oil: 1.5 }, spread: 0.45 },
  furrowback: { kind: { bait: 0.6, food: 0.8 }, item: { spice: 0.55, sweet_berries: 0.4, island_fruit: 0.5, coffee: 0.7 }, spread: 0.5 },
  bluecoat_watch: { kind: { weapon: 0.9, armor: 0.85 }, item: { powder: 0.8, bluecoat_jacket: 3 }, spread: 0.4 },
};

/** small deterministic hash -> 0..1 */
export function hash01(a: number, b: number, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16; return ((h >>> 0) % 100000) / 100000;
}
const strHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** supply / demand multiplier of an item on an island (1 = base value) */
export function localMul(island: string, it: ItemDef): number {
  const m = MARKETS[island]; if (!m) return 1;
  return m.item?.[it.id] ?? m.kind?.[it.kind] ?? 1;
}
/** day-to-day wobble: +-12% (trade goods +-22%), the same for everyone on that day */
export function drift(island: string, itemId: string, day: number): number {
  const it = ITEMS[itemId]; const amp = it?.kind === 'cargo' ? 0.22 : 0.12;
  const k = strHash(island + ':' + itemId);
  return 1 + amp * (Math.sin(day * 0.9 + (k % 628) / 100) * 0.7 + (hash01(day, k) - 0.5) * 0.6);
}
export interface PriceCtx { island: string; day: number; /** saturation of this item on this island: + bought out, - glutted (-1..1) */ sat?: number; /** haggled discount 0..0.35 (buy) / premium (sell) */ haggle?: number; /** shop markup (black market, tavern) */ markup?: number }
/** what the shop charges you for one */
export function buyPrice(itemId: string, c: PriceCtx): number {
  const it = ITEMS[itemId]; if (!it) return 0;
  const p = it.value * localMul(c.island, it) * drift(c.island, itemId, c.day) * (1 + Math.max(-0.4, Math.min(0.8, c.sat ?? 0)) * 0.6) * (c.markup ?? 1) * (1 - (c.haggle ?? 0));
  return Math.max(1, Math.round(p));
}
/** what the shop pays you for one */
export function sellPrice(itemId: string, c: PriceCtx): number {
  const it = ITEMS[itemId]; if (!it || it.kind === 'key') return 0;
  const spread = MARKETS[c.island]?.spread ?? 0.5;
  const p = it.value * localMul(c.island, it) * drift(c.island, itemId, c.day) * spread * (1 + Math.max(-0.6, Math.min(0.5, c.sat ?? 0)) * 0.7) * (1 + (c.haggle ?? 0));
  return Math.max(0, Math.round(p));
}
/** saturation change per unit traded (stock size ~ how many it takes to move the market) */
export function satStep(itemId: string): number { const it = ITEMS[itemId]; return it?.kind === 'cargo' ? 0.08 : it?.kind === 'treasure' ? 0.25 : 0.035; }
/** daily recovery toward 0 */
export const SAT_DECAY = 0.35;
/** cheap/dear word for the ledger margin (shown next to prices) */
export function priceWord(island: string, itemId: string, day: number): '' | 'cheap' | 'dear' {
  const it = ITEMS[itemId]; if (!it) return '';
  const k = localMul(island, it) * drift(island, itemId, day);
  return k < 0.86 ? 'cheap' : k > 1.15 ? 'dear' : '';
}

// ------------------------------------------------------------------------------------------------ haggling
/** A personality check: tactic vs keeper profile, captain wit, crew help (Mags the quartermaster), bounty fear. */
export interface HaggleRoll { chance: number; win: boolean; amount: number }
export function haggleRoll(o: { greed: number; liked: boolean; hated: boolean; wit: number; crewBonus: number; bounty: number; tactic: string; tries: number; roll: number }): HaggleRoll {
  let chance = 0.55 - o.greed * 0.45 + (o.wit - 5) * 0.04 + o.crewBonus;
  if (o.liked) chance += 0.25; if (o.hated) chance -= 0.35;
  if (o.tactic === 'threaten') chance += Math.min(0.25, o.bounty / 4000);
  if (o.tactic === 'lowball') chance -= 0.1;
  chance -= o.tries * 0.12;
  chance = Math.max(0.05, Math.min(0.92, chance));
  const win = o.roll < chance;
  const amount = win ? (o.tactic === 'lowball' ? 0.25 : o.liked ? 0.2 : 0.12) : (o.hated ? -0.1 : -0.04);
  return { chance, win, amount };
}
export const HAGGLE_TACTICS: { id: 'flatter' | 'bluff' | 'lowball' | 'charm' | 'threaten'; label: string; line: string; icon: string }[] = [
  { id: 'flatter', label: 'Flatter', line: 'Finest stall in the Shoals, this. Everyone says so. I say so loudest.', icon: 'star' },
  { id: 'bluff', label: 'Bluff', line: 'Funny. Fellow down the pier sells the same for half. Twice as shiny, too.', icon: 'dice' },
  { id: 'lowball', label: 'Lowball', line: 'I\'ll give you a quarter of that and a firm handshake.', icon: 'coin' },
  { id: 'charm', label: 'Charm', line: 'What if we skip the numbers and talk about your day?', icon: 'heart' },
  { id: 'threaten', label: 'Intimidate', line: 'You know whose face is on those posters, don\'t you?', icon: 'wanted' },
];
