// Persistent land state for the run: shop stock, market saturation, haggles, the deals board, knocked-out
// townsfolk, tavern recruits. Stored as one JSON string in G.flags.__land (G stays JSON-serializable; posters
// snapshot it with the rest of the run). Cached per run (bus 'run' invalidates).
import { G, bus, addGold, addBounty, toast } from '../core/state';
import { SHOPS } from '../data/shops';
import { SAT_DECAY } from '../data/economy';
import { DEAL, DEALS, BOARD_SIZE } from '../data/deals';
import { CREW_POOL } from '../data/crew';
import { hash01 } from '../data/economy';

export interface DealState { tpl: string; accepted: number; due: number; state: 'open' | 'done' | 'failed'; from: string }
export interface LandSave {
  v: 1;
  /** island -> item -> saturation (+ bought out .. - glutted) */
  sat: Record<string, Record<string, number>>;
  /** shop -> stock left today */
  stock: Record<string, { day: number; left: Record<string, number> }>;
  /** shop -> today's haggle (amount: + discount / premium, - penalty) */
  haggle: Record<string, { day: number; tries: number; amount: number; done?: boolean }>;
  /** island -> deal templates on the board today */
  board: Record<string, { day: number; offers: string[] }>;
  /** G.deals id -> details */
  deals: Record<string, DealState>;
  /** npc id -> day knocked out (back the next day) */
  ko: Record<string, number>;
  /** tavern recruits per island today */
  recruits: Record<string, { day: number; ids: string[] }>;
  /** last day processed by tickDay */
  day: number;
  /** misc per-day flags (egg_today...) */
  today: Record<string, number>;
  /** npc -> times talked (barks / first meetings) */
  met: Record<string, number>;
}

let cache: LandSave | null = null;
bus.on('run', () => { cache = null; });

export function land(): LandSave {
  if (cache) return cache;
  let s: LandSave | null = null;
  try { s = G?.flags?.__land ? JSON.parse(String(G.flags.__land)) : null; } catch { s = null; }
  if (!s || s.v !== 1) s = { v: 1, sat: {}, stock: {}, haggle: {}, board: {}, deals: {}, ko: {}, recruits: {}, day: G?.day ?? 1, today: {}, met: {} };
  for (const k of ['sat', 'stock', 'haggle', 'board', 'deals', 'ko', 'recruits', 'today', 'met'] as const) (s as unknown as Record<string, unknown>)[k] ??= {};
  cache = s;
  return s;
}
export function saveLand() { if (G && cache) G.flags.__land = JSON.stringify(cache); }

// ------------------------------------------------------------------------------------------------ time
/** advance the run clock (hours, fractional); rolls days over and runs the daily tick */
export function advanceHours(h: number) {
  if (!G) return;
  G.hour += h;
  while (G.hour >= 24) { G.hour -= 24; G.day++; }
  tickDay();
}
/** daily upkeep: saturation recovers, shelves restock, overdue deals fail, today's flags reset */
export function tickDay() {
  const s = land(); if (!G || s.day === G.day) return;
  const days = Math.max(1, G.day - s.day); s.day = G.day;
  const k = Math.pow(1 - SAT_DECAY, days);
  for (const isl of Object.values(s.sat)) for (const id of Object.keys(isl)) { isl[id] *= k; if (Math.abs(isl[id]) < 0.01) delete isl[id]; }
  s.today = {};
  for (const id of Object.keys(s.ko)) if (s.ko[id] < G.day) delete s.ko[id];
  failOverdue();
  saveLand();
}
export function todayFlag(k: string, v?: number) { const s = land(); if (v !== undefined) { s.today[k] = v; saveLand(); } return s.today[k] ?? 0; }

// ------------------------------------------------------------------------------------------------ shops
export function stockLeft(shopId: string): Record<string, number> {
  const s = land(); const shop = SHOPS[shopId]; if (!shop) return {};
  let e = s.stock[shopId];
  if (!e || e.day !== G.day) { e = { day: G.day, left: {} }; for (const l of shop.stock) e.left[l.item] = l.qty; s.stock[shopId] = e; saveLand(); }
  return e.left;
}
export function satOf(island: string, item: string) { return land().sat[island]?.[item] ?? 0; }
export function addSat(island: string, item: string, d: number) {
  const s = land(); const m = (s.sat[island] ??= {}); m[item] = Math.max(-0.9, Math.min(1, (m[item] ?? 0) + d)); saveLand();
}
export function haggleState(shopId: string) {
  const s = land(); let h = s.haggle[shopId];
  if (!h || h.day !== G.day) { h = { day: G.day, tries: 0, amount: 0 }; s.haggle[shopId] = h; }
  return h;
}

// ------------------------------------------------------------------------------------------------ deals
const passes = (cond: string | undefined) => {
  if (!cond) return true;
  const m = /^bounty>=(\d+)$/.exec(cond); if (m) return G.bounty >= +m[1];
  if (cond === 'night') return true; // night deals are on the board all day; the raccoon pins them after dark (flavour)
  return true;
};
/** today's offers on an island's board (deterministic per day, minus deals already taken) */
export function boardOffers(island: string): string[] {
  const s = land(); let b = s.board[island];
  if (!b || b.day !== G.day) {
    const pool = DEALS.filter((d) => d.from === island && passes(d.if));
    const scored = pool.map((d, i) => ({ id: d.id, k: hash01(G.day, i + 7, G.seed % 997) }));
    scored.sort((a, b2) => a.k - b2.k);
    b = { day: G.day, offers: scored.slice(0, BOARD_SIZE).map((x) => x.id) };
    s.board[island] = b; saveLand();
  }
  const taken = new Set(Object.values(s.deals).filter((d) => d.state === 'open').map((d) => d.tpl));
  return b.offers.filter((id) => !taken.has(id));
}
export function openDeals(): [string, DealState][] { return Object.entries(land().deals).filter(([, d]) => d.state === 'open'); }
export function acceptDeal(tplId: string, island: string): string | null {
  const t = DEAL[tplId]; if (!t) return null;
  const s = land(); const id = `${t.kind}:${t.id}:${G.day}`;
  if (s.deals[id]) return null;
  s.deals[id] = { tpl: t.id, accepted: G.day, due: G.day + t.days, state: 'open', from: island };
  G.deals.push({ id, with: t.client, terms: t.title + ': ' + t.text.replace('{days}', String(t.days)), dueDay: G.day + t.days });
  if (t.cargo) { const c = G.cargo.find((x) => x.id === t.cargo!.item); if (c) c.qty += t.cargo.qty; else G.cargo.push({ id: t.cargo.item, qty: t.cargo.qty }); }
  saveLand();
  return id;
}
function settle(id: string, ok: boolean) {
  const s = land(); const d = s.deals[id]; if (!d) return; const t = DEAL[d.tpl];
  d.state = ok ? 'done' : 'failed';
  const gi = G.deals.findIndex((x) => x.id === id); if (gi >= 0) G.deals.splice(gi, 1);
  if (t?.cargo) { const c = G.cargo.find((x) => x.id === t.cargo!.item); if (c) { c.qty -= Math.min(c.qty, t.cargo.qty); if (c.qty <= 0) G.cargo.splice(G.cargo.indexOf(c), 1); } }
  if (!t) return;
  if (ok) {
    addGold(t.reward.gold); if (t.reward.bounty) addBounty(t.reward.bounty); if (t.reward.renown) G.renown += t.reward.renown;
    for (const it of t.reward.items ?? []) { const x = G.inventory.find((y) => y.id === it.id); if (x) x.qty += it.qty; else G.inventory.push({ ...it }); }
    G.relations.brindle = Math.min(100, (G.relations.brindle ?? 0) + 3);
    toast(`Deal done: ${t.title}  +${t.reward.gold} G`, 'gold');
  } else {
    if (t.fail.gold) addGold(-t.fail.gold); if (t.fail.bounty) addBounty(t.fail.bounty);
    if (t.fail.relation) G.relations.brindle = Math.max(-100, (G.relations.brindle ?? 0) + t.fail.relation);
    toast(`Deal failed: ${t.title}. ${t.fail.text}`, 'bad');
  }
  saveLand();
}
/** arrivals: deliver / escort / smuggle deals whose destination is this island complete on landing */
export function arriveAt(island: string): number {
  let n = 0;
  for (const [id, d] of openDeals()) { const t = DEAL[d.tpl]; if (!t || t.kind === 'bounty' || t.to !== island) continue;
    if (t.cargo) { const have = G.cargo.find((x) => x.id === t.cargo!.item)?.qty ?? 0; if (have < t.cargo.qty) { toast(`${t.title}: the cargo is short (${have}/${t.cargo.qty}).`, 'bad'); continue; } }
    settle(id, true); n++; }
  return n;
}
/** a bounty target was beaten */
export function beatTarget(foe: string) { for (const [id, d] of openDeals()) { const t = DEAL[d.tpl]; if (t?.kind === 'bounty' && t.target?.foe === foe) settle(id, true); } }
export function failOverdue() { for (const [id, d] of openDeals()) if (G.day > d.due) settle(id, false); }

// ------------------------------------------------------------------------------------------------ townsfolk
export function knockOut(npc: string) { land().ko[npc] = G.day; saveLand(); }
export const isKO = (npc: string) => land().ko[npc] === G?.day;
/** today's tavern recruits (CREW_POOL members not aboard, 2-3 a day, stable for the day) */
export function recruitsToday(island: string): string[] {
  const s = land(); let r = s.recruits[island];
  const aboard = new Set(G.crew.map((c) => c.id));
  if (!r || r.day !== G.day) {
    const pool = CREW_POOL.filter((t) => !aboard.has(t.id)).map((t, i) => ({ id: t.id, k: hash01(G.day * 3 + 1, i, G.seed % 1013) }));
    pool.sort((a, b) => a.k - b.k);
    r = { day: G.day, ids: pool.slice(0, Math.min(pool.length, 2 + (G.day % 2))).map((x) => x.id) };
    s.recruits[island] = r; saveLand();
  }
  return r.ids.filter((id) => !aboard.has(id));
}
export function met(npc: string, inc = false) { const s = land(); if (inc) { s.met[npc] = (s.met[npc] ?? 0) + 1; saveLand(); } return s.met[npc] ?? 0; }
