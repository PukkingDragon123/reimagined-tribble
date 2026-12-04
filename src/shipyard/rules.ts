// SHIPYARD RULES: pure ship-design logic for the blueprint mode (no THREE, no DOM).
//   footprints (rotation, edge parts, centreline masts), deck levels, placement checks with readable reasons,
//   costs in gold + materials (shortfalls bought from the yard), the works order (diff of a draft against the ship),
//   the live particulars (speed, guns, cargo, bunks, morale...), damage items and their repairs.
// Grid: x 0..w-1 across the beam (0 = starboard rail), y 0..l-1 along the length (0 = bow). Deck 0 = weather deck.
import { HULLS, PARTS, FIGUREHEADS, FLAGS, type HullDef, type PartDef } from '../data/shipparts';
import type { ShipDesign, PlacedPart } from '../data/types';

export type Mat = 'wood' | 'iron' | 'cloth' | 'powder';
export const MATS: Mat[] = ['wood', 'iron', 'cloth', 'powder'];
export type Mats = Partial<Record<Mat, number>>;
export interface Cost { gold: number; mats: Mats }
export type HullId = ShipDesign['hull'];
export type Rot = 0 | 1 | 2 | 3;

/** what the yard charges per unit when the hold is short of a material (it is bought on the works order) */
export const MAT_PRICE: Record<Mat, number> = { wood: 6, iron: 16, cloth: 9, powder: 7 };
export const MAT_NAME: Record<Mat, string> = { wood: 'Timber', iron: 'Iron', cloth: 'Sailcloth', powder: 'Powder' };
/** materials per part (proposed as PartDef.mats in data/shipparts.ts) */
export const PART_MATS: Record<string, Mats> = {
  helm: { wood: 2 }, mast: { wood: 6, cloth: 4, iron: 1 }, cannon: { iron: 3, wood: 1 }, long_nine: { iron: 6, wood: 2 }, swivel: { iron: 2 },
  crane: { wood: 4, iron: 2, cloth: 1 }, raised_deck: { wood: 8 }, kitchen: { wood: 3, iron: 2 }, big_kitchen: { wood: 5, iron: 4 },
  hammocks: { wood: 2, cloth: 3 }, giant_bunk: { wood: 6, cloth: 4 }, pen: { wood: 5 }, training: { wood: 4, cloth: 1 }, storage: { wood: 2 },
  workshop: { wood: 4, iron: 2 }, sick_bay: { wood: 3, cloth: 3 }, armor: { iron: 4 }, ramp: { wood: 3, iron: 1 }, barrels: { wood: 1, powder: 2 },
  lanterns: { wood: 1, iron: 1 },
};
export const CAT_ORDER: PartDef['cat'][] = ['core', 'weapon', 'living', 'utility', 'defense', 'deco'];
export const CAT_NAME: Record<PartDef['cat'], string> = { core: 'Rigging', weapon: 'Guns', living: 'Quarters', utility: 'Works', defense: 'Defence', deco: 'Stores' };

// ---------------------------------------------------------------- decks
export const DECK_NAMES = ['Weather Deck', 'Gun Deck'];
/** brigs and galleons carry a covered gun deck below the weather deck */
export function deckCount(hull: HullId) { return hull === 'brig' || hull === 'galleon' ? 2 : 1; }
const BELOW = new Set(['cannon', 'long_nine', 'kitchen', 'big_kitchen', 'hammocks', 'giant_bunk', 'pen', 'training', 'storage', 'workshop', 'sick_bay', 'armor', 'barrels', 'lanterns']);
export function allowedBelow(part: string) { return BELOW.has(part); }
export const deckOf = (p: PlacedPart) => (p.deck ?? 0) as 0 | 1;

// ---------------------------------------------------------------- hull masks (cells the tapering bow / stern leave usable)
const MASKS = new Map<string, Uint8Array>();
/** the 3D yard registers which grid cells really lie inside the deck outline (1 = usable) once it has built a hull */
export function setHullMask(hull: HullId, mask: Uint8Array) { MASKS.set(hull, mask); }
export function cellUsable(hull: HullId, x: number, y: number) { const m = MASKS.get(hull); const w = HULLS[hull].grid.w; return !m || m[y * w + x] === 1; }

// ---------------------------------------------------------------- footprints
/** centreline column of masts (even beams: the left of the two middle cells; the mast covers both) */
export const mastX = (w: number) => (w % 2 ? (w - 1) / 2 : w / 2 - 1);
/** [across, along] in cells. Edge parts lie along the rail whatever their rotation (they face outboard). */
export function footprint(part: string, rot: number, w: number): [number, number] {
  const d = PARTS[part]; if (!d) return [1, 1];
  if (part === 'mast') return [w % 2 ? 1 : 2, 1];
  if (d.edge) return [d.size[0], d.size[1]];
  return rot % 2 ? [d.size[1], d.size[0]] : [d.size[0], d.size[1]];
}
export interface Placement { part: string; x: number; y: number; rot: Rot; deck: 0 | 1 }
export function cellsOf(pl: { part: string; x: number; y: number; rot: number }, w: number): [number, number][] {
  const [sw, sl] = footprint(pl.part, pl.rot, w); const out: [number, number][] = [];
  for (let j = 0; j < sl; j++) for (let i = 0; i < sw; i++) out.push([pl.x + i, pl.y + j]);
  return out;
}
/** side an edge part faces: -1 starboard (x = 0), +1 port */
export const edgeSide = (pl: { x: number }) => (pl.x === 0 ? -1 : 1);

/** snap a cursor cell to a legal-looking anchor for the part (rails for edge parts, centreline for masts, inside the grid) */
export function snap(d: ShipDesign, part: string, cx: number, cy: number, rot: Rot, deck: 0 | 1): Placement {
  const { w, l } = d.grid; const def = PARTS[part];
  const [sw, sl] = footprint(part, rot, w);
  let x = cx - Math.floor((sw - 1) / 2), y = cy - Math.floor((sl - 1) / 2);
  if (part === 'mast') x = mastX(w);
  else if (def?.edge) x = cx < w / 2 ? 0 : w - sw;            // the nearer rail; edge parts face outboard by themselves
  x = Math.max(0, Math.min(w - sw, x)); y = Math.max(0, Math.min(l - sl, y));
  return { part, x, y, rot: def?.edge || part === 'mast' ? 0 : rot, deck };
}

// ---------------------------------------------------------------- placement check
export interface Check { ok: boolean; reason?: string; cells: [number, number][]; blocker?: string }
const nameOf = (id: string) => PARTS[id]?.name ?? id;
const count = (d: ShipDesign, part: string, ignore?: string) => d.parts.filter((p) => p.part === part && p.uid !== ignore).length;
/** occupancy map of one deck: cell index -> uid (masts block every deck) */
export function occupancy(d: ShipDesign, deck: 0 | 1, ignore?: string): Map<number, string> {
  const m = new Map<number, string>(); const w = d.grid.w;
  for (const p of d.parts) {
    if (p.uid === ignore) continue;
    if (p.part !== 'mast' && deckOf(p) !== deck) continue;
    for (const [x, y] of cellsOf(p, w)) m.set(y * w + x, p.uid);
  }
  return m;
}
export function check(d: ShipDesign, pl: Placement, ignore?: string): Check {
  const def = PARTS[pl.part]; const { w, l } = d.grid; const cells = cellsOf(pl, w);
  const bad = (reason: string, blocker?: string): Check => ({ ok: false, reason, cells, blocker });
  if (!def) return bad('Unknown part');
  const [sw, sl] = footprint(pl.part, pl.rot, w);
  if (pl.x < 0 || pl.y < 0 || pl.x + sw > w || pl.y + sl > l) return bad('Overhangs the hull');
  if (pl.deck >= deckCount(d.hull)) return bad('This hull has one deck');
  if (pl.deck === 1 && !allowedBelow(pl.part)) return bad(`The ${def.name} belongs on the weather deck`);
  if (def.edge && pl.x !== 0 && pl.x + sw !== w) return bad('Must sit against the rail');
  for (const [x, y] of cells) if (!cellUsable(d.hull, x, y)) return bad(y < l / 2 ? 'The bow narrows here' : 'The stern narrows here');
  if (pl.part === 'mast') {
    if (pl.x !== mastX(w)) return bad('Masts stand on the centreline');
    const hull = HULLS[d.hull];
    if (count(d, 'mast', ignore) >= hull.masts) return bad(`A ${hull.name} carries ${hull.masts} mast${hull.masts > 1 ? 's' : ''}`);
    const near = d.parts.find((p) => p.part === 'mast' && p.uid !== ignore && Math.abs(p.y - pl.y) < 3);
    if (near) return bad('Too close to the other mast: the rigging fouls', near.uid);
  }
  if (def.unique && count(d, pl.part, ignore) > 0) return bad(`Only one ${def.name} aboard`);
  const occ = occupancy(d, pl.deck, ignore);
  if (pl.part === 'mast') { const occ1 = deckCount(d.hull) > 1 ? occupancy(d, 1, ignore) : null; for (const [x, y] of cells) { const u = occ.get(y * w + x) ?? occ1?.get(y * w + x); if (u) return bad(`Fouls the ${nameOf(d.parts.find((p) => p.uid === u)?.part ?? '')}`, u); } }
  else for (const [x, y] of cells) { const u = occ.get(y * w + x); if (u) return bad(`Overlaps the ${nameOf(d.parts.find((p) => p.uid === u)?.part ?? '')}`, u); }
  return { ok: true, cells };
}
export function partAt(d: ShipDesign, x: number, y: number, deck: 0 | 1): PlacedPart | null {
  const w = d.grid.w;
  for (const p of d.parts) { if (p.part !== 'mast' && deckOf(p) !== deck) continue; for (const [cx, cy] of cellsOf(p, w)) if (cx === x && cy === y) return p; }
  return null;
}
/** can this part be taken off the ship? */
export function removable(d: ShipDesign, p: PlacedPart): string | null {
  if (p.part === 'helm') return 'The helm stays: move it instead';
  if (p.part === 'mast' && count(d, 'mast') <= 1) return 'The last mast stays: move it instead';
  return null;
}

// ---------------------------------------------------------------- designs
let uidN = 0;
export const newUid = (part: string) => `${part}_${(Date.now() % 1e6).toString(36)}${(uidN++).toString(36)}`;
export const cloneDesign = (d: ShipDesign): ShipDesign => JSON.parse(JSON.stringify(d));
export const flagKey = (f: string) => (f.startsWith('flag_') ? f : 'flag_' + f);
export const flagId = (f: string) => f.replace(/^flag_/, '');
/** Repair a design into the shipyard's rules: deck field, edge parts on a rail with rot 0 (gfx/ship.ts turns them
 *  outboard from x and reads an odd rot as a swapped footprint), masts on the
 *  centreline, flags as atlas keys (ship.ts reads `flag_<id>`), damage lists present. Returns a new object. */
export function normalize(src: ShipDesign): ShipDesign {
  const d = cloneDesign(src); const { w, l } = d.grid;
  d.damage = { sails: 0, railings: [], floors: [], fire: [], flooded: [], missing: [], ...(d.damage || {}) } as ShipDesign['damage'];
  d.flag = flagKey(d.flag || 'jolly');
  for (const p of d.parts) {
    p.deck = (p.deck ?? 0) as 0 | 1; if (p.hp == null) p.hp = 100;
    const def = PARTS[p.part]; if (!def) continue;
    if (p.part === 'mast') { p.x = mastX(w); p.rot = 0; }
    else if (def.edge) { const [sw] = footprint(p.part, 0, w); p.x = p.x > 0 ? w - sw : 0; p.rot = 0; }
    const [sw, sl] = footprint(p.part, p.rot, w); p.x = Math.max(0, Math.min(w - sw, p.x)); p.y = Math.max(0, Math.min(l - sl, p.y));
  }
  return d;
}
/** for the 3D: ship.ts draws every part on the weather deck, so the lower deck is filtered out */
export function weatherDeckOnly(d: ShipDesign): ShipDesign { return { ...d, parts: d.parts.filter((p) => deckOf(p) === 0) }; }
/** design-level problems: missing helm / mast, illegal parts (after a hull change) */
export function problems(d: ShipDesign): string[] {
  const out: string[] = [];
  if (!d.parts.some((p) => p.part === 'helm')) out.push('No helm: nobody can steer');
  if (!d.parts.some((p) => p.part === 'mast')) out.push('No mast: she will not sail');
  return out;
}

// ---------------------------------------------------------------- particulars (the live effects summary)
export interface Particulars {
  hull: HullDef; maxHp: number; hp: number; speed: number; turn: number; guns: number; port: number; starboard: number; gunRange: number;
  cargo: number; bunks: number; giantBeds: number; food: number; morale: number; xp: number; pens: number; repair: number; heal: number;
  board: number; swing: number; masts: number; aboard: number; sleepOnDeck: number; cooks: number;
}
export interface CrewInfo { aboard: number; giants: number; companions: number }
export function particulars(d: ShipDesign, crew: CrewInfo = { aboard: 4, giants: 0, companions: 0 }): Particulars {
  const hull = HULLS[d.hull]; const e: Record<string, number> = {};
  let port = 0, star = 0, masts = 0, cooks = 0;
  for (const p of d.parts) {
    const def = PARTS[p.part]; if (!def) continue;
    if ((d.damage?.missing ?? []).includes(p.uid)) continue;
    for (const [k, v] of Object.entries(def.effects)) e[k] = (e[k] ?? 0) + (v as number);
    if (def.effects.guns) { if (edgeSide(p) < 0) star += def.effects.guns; else port += def.effects.guns; }
    if (p.part === 'mast') masts++;
    if (def.job === 'cook') cooks++;
  }
  const sails = d.damage?.sails ?? 0;
  const weight = d.parts.reduce((a, p) => a + (p.part === 'armor' ? 0.12 : p.part === 'long_nine' ? 0.2 : p.part === 'cannon' ? 0.06 : 0), 0);
  const speed = Math.max(2, hull.speed * (0.62 + 0.38 * Math.min(1, masts / hull.masts)) * (1 - 0.3 * sails) - weight);
  const bunks = (e.crewCap ?? 0) + 2; // the captain's cot and the bosun's locker
  const sleepOnDeck = Math.max(0, crew.aboard - bunks) + Math.max(0, crew.giants - (e.giantBeds ?? 0));
  const morale = (e.morale ?? 0) - sleepOnDeck * 2 - (cooks ? 0 : 6);
  return {
    hull, maxHp: hull.maxHp + (e.hp ?? 0), hp: d.hp, speed, turn: hull.turn, guns: (e.guns ?? 0), port, starboard: star, gunRange: e.gunRange ?? 0,
    cargo: 6 + (e.cargo ?? 0), bunks, giantBeds: e.giantBeds ?? 0, food: e.food ?? 0, morale, xp: e.xp ?? 0, pens: e.pens ?? 0, repair: e.repair ?? 0,
    heal: e.heal ?? 0, board: e.board ?? 0, swing: e.swing ?? 0, masts, aboard: crew.aboard, sleepOnDeck, cooks,
  };
}
/** warnings the ledger prints in red pencil */
export function warnings(p: Particulars, crew: CrewInfo): string[] {
  const out: string[] = [];
  if (p.sleepOnDeck > 0) out.push(`${p.sleepOnDeck} crew sleep on deck (-${p.sleepOnDeck * 2} morale)`);
  if (!p.cooks) out.push('No galley: hardtack only (-6 morale)');
  if (crew.companions > p.pens + 1) out.push(`${crew.companions - p.pens - 1} companion${crew.companions - p.pens - 1 > 1 ? 's have' : ' has'} no pen`);
  if (p.masts < p.hull.masts) out.push(`${p.hull.masts - p.masts} empty mast step${p.hull.masts - p.masts > 1 ? 's' : ''}: slow`);
  if (!p.guns) out.push('Unarmed');
  return out;
}

// ---------------------------------------------------------------- costs + works order
export const FIGURE_NAME: Record<string, string> = { none: 'Bare stem', gull: 'Carved Gull', mermaid: 'Mermaid', ram: 'Iron Ram', woolwyrm: 'Woolwyrm', skull: 'Grinning Skull', crown: 'Sea Crown', bust: 'Marble Bust', whale: 'Whale', shark: 'Shark' };
export const FIGURE_COST: Record<string, Cost> = {
  none: { gold: 0, mats: {} }, gull: { gold: 60, mats: { wood: 2 } }, mermaid: { gold: 160, mats: { wood: 4 } }, ram: { gold: 120, mats: { iron: 4 } },
  woolwyrm: { gold: 180, mats: { wood: 4 } }, skull: { gold: 140, mats: { wood: 3 } }, crown: { gold: 220, mats: { wood: 2, iron: 1 } },
  bust: { gold: 150, mats: {} }, whale: { gold: 150, mats: {} }, shark: { gold: 150, mats: {} },
};
export const FIGUREHEAD_IDS = [...new Set([...FIGUREHEADS, 'whale', 'shark', 'bust'])];
export const FLAG_IDS = FLAGS.slice();
export const FLAG_NAME: Record<string, string> = { jolly: 'Jolly Roger', biscuit: 'The Biscuit', crossed_ladles: 'Crossed Ladles', eye: 'The Watching Eye', crown: 'Broken Crown', wyrm: 'The Woolwyrm' };
export interface Swatch { c: string; name: string }
export const PAINTS: Record<'sailColor' | 'hullColor' | 'trimColor', Swatch[]> = {
  sailColor: [{ c: '#efe3c8', name: 'Natural canvas' }, { c: '#f6f2ea', name: 'Bleached' }, { c: '#b88a5a', name: 'Tan bark' }, { c: '#c9a050', name: 'Ochre' },
    { c: '#8a2a26', name: 'Crimson' }, { c: '#2a3a5a', name: 'Midnight' }, { c: '#4a6a4a', name: 'Kelp' }, { c: '#2e2a2c', name: 'Black' }],
  hullColor: [{ c: '#7a5233', name: 'Oiled teak' }, { c: '#c8b8a0', name: 'Sun-bleached' }, { c: '#24201e', name: 'Tarred black' }, { c: '#4a6488', name: 'Admiralty blue' },
    { c: '#8a2a26', name: 'Red lead' }, { c: '#3e5e4a', name: 'Sea green' }, { c: '#e8e0cc', name: 'White lead' }],
  trimColor: [{ c: '#c9a24a', name: 'Gold leaf' }, { c: '#ece4d0', name: 'White' }, { c: '#9a2a20', name: 'Vermilion' }, { c: '#3c5a6e', name: 'Slate blue' },
    { c: '#2a2624', name: 'Black' }, { c: '#3c6a4a', name: 'Green' }, { c: '#6a2e24', name: 'Ochre red' }],
};
export const PAINT_COST: Record<'sailColor' | 'hullColor' | 'trimColor', Cost> = { sailColor: { gold: 20, mats: { cloth: 2 } }, hullColor: { gold: 35, mats: {} }, trimColor: { gold: 15, mats: {} } };
export const paintName = (k: keyof typeof PAINTS, c: string) => PAINTS[k].find((s) => s.c.toLowerCase() === c.toLowerCase())?.name ?? c;

export function partCost(part: string): Cost { return { gold: PARTS[part]?.cost ?? 0, mats: { ...(PART_MATS[part] ?? {}) } }; }
const half = (m: Mats): Mats => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, -Math.floor((v ?? 0) / 2)]).filter(([, v]) => v)) as Mats;
export const rowName = (y: number, l: number) => (y < l * 0.3 ? 'forward' : y > l * 0.7 ? 'aft' : 'amidships');
export const sideName = (x: number, w: number) => (x === 0 ? 'starboard' : x >= w - 2 ? 'port' : 'centre');
export function partWhere(d: ShipDesign, p: { part: string; x: number; y: number; rot: number; deck?: number }) {
  const def = PARTS[p.part]; const { w, l } = d.grid;
  const deck = (p.deck ?? 0) === 1 ? ', below' : '';
  if (p.part === 'mast') { const ms = d.parts.filter((q) => q.part === 'mast').sort((a, b) => a.y - b.y); const i = ms.findIndex((q) => q.y === p.y); return (ms.length === 1 ? 'main' : ms.length === 2 ? ['fore', 'main'][i] ?? 'main' : ['fore', 'main', 'mizzen'][i] ?? 'main') + 'mast'; }
  if (def?.edge) return `${edgeSide(p) < 0 ? 'starboard' : 'port'} rail, ${rowName(p.y, l)}${deck}`;
  return `${rowName(p.y, l)}${deck}`;
}

export type LineKind = 'build' | 'scrap' | 'shift' | 'hull' | 'paint' | 'flag' | 'figurehead' | 'name' | 'repair';
export interface WorkLine { key: string; kind: LineKind; label: string; note?: string; gold: number; mats: Mats; uid?: string; part?: string }
/** the shipwright's works order: what it takes to turn `orig` into `draft` (+ the chosen repairs) */
export function worksOrder(orig: ShipDesign, draft: ShipDesign, repairs: DamageItem[] = []): WorkLine[] {
  const out: WorkLine[] = [];
  if (orig.hull !== draft.hull) {
    const nh = HULLS[draft.hull], oh = HULLS[orig.hull];
    out.push({ key: 'hull', kind: 'hull', label: `New hull: ${nh.name}`, note: `${oh.name} taken in part-exchange`, gold: nh.cost - Math.floor(oh.cost * 0.5), mats: { wood: Math.round(nh.grid.w * nh.grid.l * 0.3) } });
  }
  const before = new Map(orig.parts.map((p) => [p.uid, p]));
  const after = new Map(draft.parts.map((p) => [p.uid, p]));
  for (const p of draft.parts) {
    const o = before.get(p.uid); const def = PARTS[p.part]; if (!def) continue;
    if (!o) out.push({ key: 'b:' + p.uid, kind: 'build', label: def.name, note: partWhere(draft, p), gold: def.cost, mats: { ...(PART_MATS[p.part] ?? {}) }, uid: p.uid, part: p.part });
    else if (o.x !== p.x || o.y !== p.y || o.rot !== p.rot || deckOf(o) !== deckOf(p)) out.push({ key: 's:' + p.uid, kind: 'shift', label: `Shift ${def.name}`, note: partWhere(draft, p), gold: Math.max(5, Math.round(def.cost * 0.1)), mats: {}, uid: p.uid, part: p.part });
  }
  for (const p of orig.parts) {
    if (after.has(p.uid)) continue; const def = PARTS[p.part]; if (!def) continue;
    out.push({ key: 'x:' + p.uid, kind: 'scrap', label: `Strip ${def.name}`, note: 'salvage', gold: -Math.floor(def.cost * 0.5), mats: half(PART_MATS[p.part] ?? {}), uid: p.uid, part: p.part });
  }
  for (const k of ['sailColor', 'hullColor', 'trimColor'] as const) if (orig[k].toLowerCase() !== draft[k].toLowerCase()) {
    const c = PAINT_COST[k]; out.push({ key: 'p:' + k, kind: 'paint', label: k === 'sailColor' ? 'Dye the sails' : k === 'hullColor' ? 'Paint the hull' : 'Paint the trim', note: paintName(k, draft[k]), gold: c.gold, mats: { ...c.mats } });
  }
  if (flagKey(orig.flag) !== flagKey(draft.flag)) out.push({ key: 'flag', kind: 'flag', label: 'Sew a new flag', note: FLAG_NAME[flagId(draft.flag)] ?? flagId(draft.flag), gold: 12, mats: { cloth: 1 } });
  if (orig.figurehead !== draft.figurehead) { const c = FIGURE_COST[draft.figurehead] ?? { gold: 100, mats: {} }; out.push({ key: 'fig', kind: 'figurehead', label: draft.figurehead === 'none' ? 'Saw off the figurehead' : 'Carve a figurehead', note: FIGURE_NAME[draft.figurehead] ?? draft.figurehead, gold: c.gold, mats: { ...c.mats } }); }
  if (orig.name !== draft.name) out.push({ key: 'name', kind: 'name', label: 'Rechristen her', note: draft.name, gold: 5, mats: {} });
  for (const r of repairs) out.push({ key: 'r:' + r.id, kind: 'repair', label: r.label, note: r.where, gold: r.cost.gold, mats: { ...r.cost.mats } });
  return out;
}
export interface Wallet { gold: number; materials: Record<Mat, number> }
export interface OrderTotal { gold: number; mats: Record<Mat, number>; short: Record<Mat, number>; buy: number; total: number; ok: boolean; empty: boolean }
export function orderTotal(lines: WorkLine[], have: Wallet): OrderTotal {
  const mats = { wood: 0, iron: 0, cloth: 0, powder: 0 } as Record<Mat, number>; let gold = 0;
  for (const ln of lines) { gold += ln.gold; for (const m of MATS) mats[m] += ln.mats[m] ?? 0; }
  const short = { wood: 0, iron: 0, cloth: 0, powder: 0 } as Record<Mat, number>; let buy = 0;
  for (const m of MATS) { short[m] = Math.max(0, mats[m] - (have.materials[m] ?? 0)); buy += short[m] * MAT_PRICE[m]; }
  const total = gold + buy;
  return { gold, mats, short, buy, total, ok: total <= have.gold, empty: lines.length === 0 };
}
/** spend (or refund) an order from a wallet in place */
export function pay(t: OrderTotal, w: Wallet) {
  w.gold = Math.max(0, w.gold - t.total);
  for (const m of MATS) w.materials[m] = Math.max(0, (w.materials[m] ?? 0) - (t.mats[m] - t.short[m]));
}

// ---------------------------------------------------------------- damage
export type DamageKind = 'sails' | 'rail' | 'floor' | 'fire' | 'flood' | 'missing' | 'hull';
export interface DamageItem { id: string; kind: DamageKind; label: string; where: string; cost: Cost; secs: number; ref?: number | string; cell?: [number, number]; side?: -1 | 1 }
const cellOf = (ci: number, w: number): [number, number] => [ci % w, Math.floor(ci / w)];
const cellName = (x: number, y: number, w: number, l: number) => `${sideName(x, w)}, ${rowName(y, l)}`;
/** every repairable hurt on a design, cheapest first within a kind */
export function damageItems(d: ShipDesign): DamageItem[] {
  const dm = d.damage; if (!dm) return []; const { w, l } = d.grid; const out: DamageItem[] = [];
  if ((dm.sails ?? 0) > 0.02) out.push({ id: 'sails', kind: 'sails', label: 'Patch the sails', where: `${Math.round(dm.sails * 100)}% torn`, cost: { gold: Math.round(dm.sails * 60), mats: { cloth: Math.max(1, Math.ceil(dm.sails * 8)) } }, secs: 3.5 });
  for (const i of dm.railings ?? []) { const row = Math.floor(i / 2), side = i % 2 ? 1 : -1; out.push({ id: 'rail:' + i, kind: 'rail', label: 'Mend the rail', where: `${side < 0 ? 'starboard' : 'port'}, ${rowName(row, l)}`, cost: { gold: 6, mats: { wood: 1 } }, secs: 2.2, ref: i, cell: [side < 0 ? 0 : w - 1, row], side: side as -1 | 1 }); }
  for (const ci of dm.floors ?? []) { const [x, y] = cellOf(ci, w); out.push({ id: 'floor:' + ci, kind: 'floor', label: 'Replank the deck', where: cellName(x, y, w, l), cost: { gold: 8, mats: { wood: 2 } }, secs: 2.6, ref: ci, cell: [x, y] }); }
  for (const ci of dm.fire ?? []) { const [x, y] = cellOf(ci, w); out.push({ id: 'fire:' + ci, kind: 'fire', label: 'Douse the fire', where: cellName(x, y, w, l), cost: { gold: 0, mats: {} }, secs: 2, ref: ci, cell: [x, y] }); }
  for (const ci of dm.flooded ?? []) { const [x, y] = cellOf(ci, w); out.push({ id: 'flood:' + ci, kind: 'flood', label: 'Pump and caulk', where: cellName(x, y, w, l), cost: { gold: 10, mats: { wood: 1 } }, secs: 3, ref: ci, cell: [x, y] }); }
  for (const uid of dm.missing ?? []) { const p = d.parts.find((q) => q.uid === uid); if (!p) continue; const c = partCost(p.part); out.push({ id: 'missing:' + uid, kind: 'missing', label: `Rebuild the ${PARTS[p.part]?.name ?? p.part}`, where: partWhere(d, p), cost: { gold: Math.floor(c.gold * 0.5), mats: Object.fromEntries(Object.entries(c.mats).map(([k, v]) => [k, Math.ceil((v ?? 0) * 0.5)])) as Mats }, secs: 3, ref: uid, cell: [p.x, p.y] }); }
  if (d.hp < d.maxHp - 1) { const def = d.maxHp - d.hp; out.push({ id: 'hull', kind: 'hull', label: 'Caulk and plank the hull', where: `${Math.round(d.hp)} / ${d.maxHp} hull`, cost: { gold: Math.round(def * 0.4), mats: { wood: Math.ceil(def / 18), iron: Math.ceil(def / 90) } }, secs: 4 }); }
  return out;
}
/** clear one item from a design (after the crew finished it) */
export function repair(d: ShipDesign, it: DamageItem) {
  const dm = d.damage;
  switch (it.kind) {
    case 'sails': dm.sails = 0; break;
    case 'rail': dm.railings = dm.railings.filter((i) => i !== it.ref); break;
    case 'floor': dm.floors = dm.floors.filter((i) => i !== it.ref); break;
    case 'fire': dm.fire = dm.fire.filter((i) => i !== it.ref); break;
    case 'flood': dm.flooded = dm.flooded.filter((i) => i !== it.ref); break;
    case 'missing': dm.missing = dm.missing.filter((u) => u !== it.ref); break;
    case 'hull': d.hp = d.maxHp; break;
  }
}
/** keep damage lists consistent with a (re)designed ship: drop refs to parts that left, cells off a new grid */
export function tidyDamage(d: ShipDesign) {
  const dm = d.damage; const { w, l } = d.grid; const n = w * l; const uids = new Set(d.parts.map((p) => p.uid));
  dm.missing = (dm.missing ?? []).filter((u) => uids.has(u));
  dm.floors = (dm.floors ?? []).filter((c) => c < n); dm.fire = (dm.fire ?? []).filter((c) => c < n); dm.flooded = (dm.flooded ?? []).filter((c) => c < n);
  dm.railings = (dm.railings ?? []).filter((i) => i < l * 2);
}

// ---------------------------------------------------------------- hull change
/** move a draft onto another hull: parts that still fit keep their place (shifted to the new rails / centreline),
 *  the rest are dropped; a helm and a mast are added back if lost. Returns the dropped parts. */
export function refit(d: ShipDesign, hull: HullId): PlacedPart[] {
  const H = HULLS[hull]; const oldW = d.grid.w, oldL = d.grid.l;
  d.hull = hull; d.grid = { ...H.grid }; d.maxHp = H.maxHp; d.hp = Math.min(d.hp, H.maxHp);
  const keep: PlacedPart[] = [], dropped: PlacedPart[] = [];
  const parts = d.parts.slice().sort((a, b) => (a.part === 'helm' ? -1 : b.part === 'helm' ? 1 : a.part === 'mast' ? -1 : b.part === 'mast' ? 1 : 0));
  d.parts = [];
  for (const p of parts) {
    const def = PARTS[p.part]; if (!def) continue;
    // scale the position along the hull so a bow gun stays forward and the helm stays aft
    const fy = Math.round(((p.y + 0.5) / oldL) * H.grid.l - 0.5); const fx = def.edge ? (p.x === 0 ? 0 : H.grid.w - 1) : Math.round(((p.x + 0.5) / oldW) * H.grid.w - 0.5);
    let pl = snap(d, p.part, fx, fy, p.rot as Rot, deckCount(hull) > 1 ? deckOf(p) : 0);
    let c = check(d, pl);
    for (let r = 1; !c.ok && r < 4; r++) for (const dy of [-r, r]) { if (c.ok) break; const q = snap(d, p.part, fx, fy + dy, p.rot as Rot, pl.deck); const cq = check(d, q); if (cq.ok) { pl = q; c = cq; } }
    if (c.ok) { const np = { ...p, x: pl.x, y: pl.y, rot: pl.rot, deck: pl.deck }; d.parts.push(np); keep.push(np); } else dropped.push(p);
  }
  if (!d.parts.some((p) => p.part === 'helm')) { const pl = snap(d, 'helm', mastX(H.grid.w), H.grid.l - 1, 0, 0); if (check(d, pl).ok) d.parts.push({ uid: newUid('helm'), part: 'helm', x: pl.x, y: pl.y, rot: 0, hp: 100, deck: 0 }); }
  if (!d.parts.some((p) => p.part === 'mast')) { for (let y = Math.floor(H.grid.l * 0.4); y < H.grid.l; y++) { const pl = snap(d, 'mast', 0, y, 0, 0); if (check(d, pl).ok) { d.parts.push({ uid: newUid('mast'), part: 'mast', x: pl.x, y: pl.y, rot: 0, hp: 100, deck: 0 }); break; } } }
  tidyDamage(d);
  return dropped;
}
