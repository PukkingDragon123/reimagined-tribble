// Shops: a keeper's counter as a ledger board. Left page = the counter (stock + services), right page = your hold
// (what they'll buy). Click / A buys one, Shift-click / pad X buys five. Prices: data/economy.ts (island supply and
// demand, the day's drift, saturation from your own trading, today's haggle). Every trade clinks.
import { G, addGold, invAdd, toast } from '../core/state';
import { audio } from '../core/audio';
import { input } from '../core/input';
import { panel, button, h, icon, itemIcon, chip, tip, type Panel } from '../ui';
import { portrait } from '../chars/portrait';
import { ITEMS } from '../data/items';
import { ANIMALS } from '../data/animals';
import { PORTS } from '../data/sea';
import { PARTS } from '../data/shipparts';
import { SHOPS, isOpen, type ShopDef, type ServiceDef } from '../data/shops';
import { NPCS } from '../data/town';
import { buyPrice, sellPrice, satStep, priceWord } from '../data/economy';
import { stockLeft, satOf, addSat, haggleState, saveLand } from './state';
import { npcLook } from './npcs';
import { openHaggle } from './haggle';
import type { LandCtx } from './ctx';

const QUIPS = {
  buy: ['Pleasure.', 'Spend it wisely. Or don\'t, I\'m not your mum.', 'Good choice.', 'Mind how you carry that.', 'Ha! Sold.'],
  sell: ['I\'ll find a use for it.', 'Hmm. Fine.', 'One person\'s junk...', 'Into the pile it goes.'],
  poor: ['Your purse says no, captain.', 'Come back richer.', 'That\'s more gold than you have. I checked.'],
  empty: ['That\'s the last of it till morning.', 'Sold out. Come back tomorrow.'],
};
const say = (a: string[]) => a[Math.floor(Math.random() * a.length)];

// ship part crates the blueprint table installs (registered as items so every inventory UI can show them)
for (const s of Object.values(SHOPS)) for (const sv of s.services ?? []) {
  const m = /^part:(\w+)/.exec(sv.effect); if (!m) continue; const p = PARTS[m[1]]; if (!p) continue;
  const id = 'part:' + p.id; if (!ITEMS[id]) ITEMS[id] = { id, name: 'Part crate: ' + p.name, kind: 'material', value: Math.round(sv.price * 0.5), desc: p.desc + ' (Install at the blueprint table.)', icon: 'chest' };
}

interface Row { el: HTMLButtonElement; refresh(): void; act(n: number): void; detail(): void }

export async function openShop(ctx: LandCtx, shopId: string): Promise<void> {
  const shop = SHOPS[shopId]; if (!shop) return;
  const keeper = NPCS[shop.keeper];
  if (!isOpen(shop, G.hour)) { toast(`${shop.name} is shut. Open ${fmtH(shop.open[0])} to ${fmtH(shop.open[1])}.`, 'info'); return; }
  ctx.hold(true);
  audio.sfx('bell', { vol: 0.35 });
  let resolve!: () => void; const done = new Promise<void>((r) => (resolve = r));
  const P: Panel = panel({ title: shop.name, icon: shop.icon, skin: shop.skin, width: 1260, height: 740, close: () => close(), veil: true, straps: true, cls: 'land-shop', nav: { onX: () => act(5), onY: () => haggle() } });
  const B = P.body; B.classList.add('ls-body');
  // ---- head: keeper cameo, name, mood line, purse
  const head = h('div', 'ls-head', B);
  const cam = h('div', 'ls-cameo', head);
  if (keeper) { try { cam.appendChild(portrait(npcLook(keeper), { pose: 'bust', size: 192, bg: null, expression: 'smile' })); } catch { /* portrait studio busy */ } }
  const who = h('div', 'ls-who', head);
  h('div', 'ls-name', who, keeper?.name ?? shop.name); h('div', 'ls-title', who, keeper?.title ?? '');
  const mood = h('div', 'ls-mood', who, '"' + shop.blurb + '"');
  const purse = h('div', 'ls-purse', head); const gold = chip('gold', G.gold, purse);
  const hag = h('div', 'ls-haggle', purse);
  // ---- two ledger pages
  const cols = h('div', 'ls-cols', B);
  const left = h('section', 'ls-page', cols), right = h('section', 'ls-page', cols);
  h('h3', '', left, shop.kind === 'shipwright' ? 'The Slip' : shop.kind === 'tailor' ? 'The Pattern Book' : 'On the Counter');
  h('h3', '', right, 'Your Hold');
  const buyList = h('div', 'list ls-list', left), sellList = h('div', 'list ls-list', right);
  const det = h('div', 'ls-detail', B);
  const rows: Row[] = [];
  const hint = h('div', 'ls-hint', B);
  hint.append(h('span', '', undefined, 'Buy / sell one'), glyphText('confirm'), h('span', '', undefined, '  Five'), glyphText('interact', 'Shift'), h('span', '', undefined, '  Haggle'), glyphText('companion', 'H'));

  const pc = () => ({ island: ctx.id, day: G.day, haggle: haggleState(shop.id).amount, markup: shop.markup });
  const setMood = (t: string) => { mood.textContent = '"' + t + '"'; mood.classList.remove('pop'); void mood.offsetWidth; mood.classList.add('pop'); };
  const refreshAll = () => { for (const r of rows) r.refresh(); gold.set(G.gold); const hs = haggleState(shop.id); hag.textContent = hs.amount > 0 ? `Haggled: ${Math.round(hs.amount * 100)}% off` : hs.amount < 0 ? `Annoyed: +${Math.round(-hs.amount * 100)}%` : ''; hag.className = 'ls-haggle' + (hs.amount > 0 ? ' good' : hs.amount < 0 ? ' bad' : ''); };

  // ---- the counter: services first, then stock
  for (const sv of shop.services ?? []) rows.push(serviceRow(ctx, shop, sv, buyList, det, setMood, refreshAll));
  const left0 = stockLeft(shop.id);
  for (const line of shop.stock) if (ITEMS[line.item]) rows.push(itemRow(ctx, shop, line.item, buyList, det, setMood, refreshAll, () => left0[line.item] ?? 0));
  // ---- your hold: what they'd buy
  const sellables = () => {
    const out: { id: string; where: 'inventory' | 'cargo' }[] = [];
    for (const where of ['inventory', 'cargo'] as const) for (const s of G[where]) { const it = ITEMS[s.id]; if (!it || s.qty <= 0 || it.kind === 'key' || s.id.startsWith('part:')) continue; if (shop.buys.includes('*') || shop.buys.includes(it.kind)) out.push({ id: s.id, where }); }
    return out;
  };
  const sellRows: Row[] = [];
  const buildSell = () => {
    for (const r of sellRows) { r.el.remove(); rows.splice(rows.indexOf(r), 1); } sellRows.length = 0;
    const s = sellables();
    if (!s.length) { sellList.replaceChildren(h('div', 'ls-empty', undefined, 'Nothing they want. Your hold is either empty or full of things nobody wants. Probably both.')); return; }
    sellList.replaceChildren();
    for (const x of s) { const r = sellRow(ctx, shop, x.id, x.where, sellList, det, setMood, () => { refreshAll(); if (!(G[x.where].find((y) => y.id === x.id)?.qty)) buildSell(); }); sellRows.push(r); rows.push(r); }
  };
  buildSell();
  if (shop.kind === 'shipwright') materialRows(ctx, shop, sellList, det, setMood, refreshAll, rows);
  refreshAll();
  // ---- foot
  P.footer(button('Haggle', () => haggle(), { style: 'wood', icon: 'dice', glyph: 'companion' }), button('Leave', () => close(), { style: 'red', icon: 'back', glyph: 'cancel' }));
  await P.open();
  const offKeys = (e: KeyboardEvent) => { if (e.code === 'KeyH' && !e.repeat) { e.preventDefault(); haggle(); } };
  addEventListener('keydown', offKeys);

  function act(n: number) { const el = document.activeElement as HTMLElement; const r = rows.find((x) => x.el === el); if (r) r.act(n); }
  async function haggle() {
    if (!keeper?.haggle) { setMood('Prices are prices here, captain.'); audio.sfx('ui_error', { vol: 0.5 }); return; }
    P.el.classList.add('dim'); await openHaggle(ctx, shop, keeper); P.el.classList.remove('dim'); refreshAll();
    const hs = haggleState(shop.id); setMood(hs.amount > 0 ? say(keeper.haggle.win) : hs.amount < 0 ? say(keeper.haggle.lose) : shop.blurb);
  }
  async function close() { removeEventListener('keydown', offKeys); saveLand(); await P.close(); ctx.hold(false); resolve(); }
  return done;
}

const fmtH = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
function glyphText(_a: string, key?: string) { const s = h('span', 'ls-key', undefined, key ?? (_a === 'confirm' ? 'Click' : _a)); return s; }

function rowShell(parent: HTMLElement, ic: HTMLElement, label: string): { el: HTMLButtonElement; sub: HTMLElement; val: HTMLElement; tag: HTMLElement } {
  const el = h('button', 'row focusable ls-row', parent) as HTMLButtonElement; el.type = 'button';
  el.appendChild(ic);
  const m = h('span', 'r-main', el); h('span', 'r-label', m, label); const sub = h('span', 'r-sub', m, '');
  const tag = h('span', 'ls-tag', el, '');
  const val = h('span', 'r-val ls-price', el, '');
  return { el, sub, val, tag };
}
function flash(el: HTMLElement, cls: string) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function itemDetail(det: HTMLElement, id: string, extra = '') {
  const it = ITEMS[id]; if (!it) return; det.replaceChildren();
  det.appendChild(itemIcon(id, 64));
  const t = h('div', 'ls-d-text', det); h('div', 'ls-d-name', t, it.name); h('div', 'ls-d-desc', t, it.desc + (extra ? '  ' + extra : ''));
  const fx = Object.entries(it.effect ?? {}).map(([k, v]) => `${v > 0 ? '+' : ''}${k === 'spd' ? Math.round(v * 100) + '%' : v} ${EFX[k] ?? k}`);
  if (fx.length) h('div', 'ls-d-fx', t, fx.join('   '));
}
const EFX: Record<string, string> = { food: 'days of food', morale: 'morale', heal: 'HP', dmg: 'damage', hp: 'max HP', spd: 'swing speed' };

function itemRow(ctx: LandCtx, shop: ShopDef, id: string, parent: HTMLElement, det: HTMLElement, mood: (t: string) => void, refreshAll: () => void, left: () => number): Row {
  const it = ITEMS[id]; const r = rowShell(parent, itemIcon(id, 40), it.name);
  const price = () => buyPrice(id, { island: ctx.id, day: G.day, sat: satOf(ctx.id, id), haggle: haggleState(shop.id).amount, markup: shop.markup });
  const row: Row = {
    el: r.el,
    refresh() { const n = left(); const p = price(); r.val.textContent = p + ' G'; r.sub.textContent = n > 0 ? `${n} on the counter` : 'sold out'; const w = priceWord(ctx.id, id, G.day); r.tag.textContent = w; r.tag.className = 'ls-tag ' + w; r.el.classList.toggle('dim', n <= 0); r.el.classList.toggle('poor', G.gold < p); },
    act(n) {
      let bought = 0;
      for (let i = 0; i < n; i++) {
        const stock = stockLeft(shop.id); if ((stock[id] ?? 0) <= 0) { if (!bought) { mood(say(QUIPS.empty)); audio.sfx('ui_error', { vol: 0.5 }); } break; }
        const p = price(); if (G.gold < p) { if (!bought) { mood(say(QUIPS.poor)); audio.sfx('ui_error', { vol: 0.5 }); flash(r.el, 'deny'); } break; }
        addGold(-p); stock[id]--; invAdd(id, 1, it.kind === 'cargo' ? 'cargo' : 'inventory'); addSat(ctx.id, id, satStep(id)); bought++;
      }
      if (bought) { audio.sfx(bought > 1 ? 'coins_big' : 'coin', { vol: 0.7 }); flash(r.el, 'sold'); mood(say(QUIPS.buy)); saveLand(); refreshAll(); }
    },
    detail() { itemDetail(det, id); },
  };
  r.el.addEventListener('click', (e) => row.act(e.shiftKey ? 5 : 1));
  r.el.addEventListener('focus', () => row.detail()); r.el.addEventListener('mouseenter', () => row.detail());
  return row;
}
function sellRow(ctx: LandCtx, shop: ShopDef, id: string, where: 'inventory' | 'cargo', parent: HTMLElement, det: HTMLElement, mood: (t: string) => void, after: () => void): Row {
  const it = ITEMS[id]; const r = rowShell(parent, itemIcon(id, 40), it.name);
  const price = () => Math.round(sellPrice(id, { island: ctx.id, day: G.day, sat: satOf(ctx.id, id), haggle: haggleState(shop.id).amount }) * (shop.id === 'black' ? 1.15 : 1));
  const have = () => G[where].find((s) => s.id === id)?.qty ?? 0;
  const row: Row = {
    el: r.el,
    refresh() { r.val.textContent = price() + ' G'; r.sub.textContent = `you have ${have()}${where === 'cargo' ? ' (cargo)' : ''}`; const w = priceWord(ctx.id, id, G.day); r.tag.textContent = w === 'dear' ? 'wanted' : w === 'cheap' ? 'glut' : ''; r.tag.className = 'ls-tag ' + (w === 'dear' ? 'cheap' : w === 'cheap' ? 'dear' : ''); },
    act(n) {
      let sold = 0;
      // cargo promised to an open deal is not for sale
      for (let i = 0; i < n; i++) { const s = G[where].find((x) => x.id === id); if (!s || s.qty <= 0) break; const p = price(); s.qty--; if (s.qty <= 0) G[where].splice(G[where].indexOf(s), 1); addGold(p); addSat(ctx.id, id, -satStep(id)); sold++; }
      if (sold) { audio.sfx(sold > 1 ? 'coins_big' : 'coin', { vol: 0.7, rate: 1.1 }); mood(say(QUIPS.sell)); saveLand(); after(); }
    },
    detail() { itemDetail(det, id, `They pay ${price()} G each.`); },
  };
  r.el.addEventListener('click', (e) => row.act(e.shiftKey ? 5 : 1));
  r.el.addEventListener('focus', () => row.detail()); r.el.addEventListener('mouseenter', () => row.detail());
  return row;
}
/** shipwright: raw materials go to the ship's stores (G.materials), sold from there */
function materialRows(ctx: LandCtx, shop: ShopDef, parent: HTMLElement, det: HTMLElement, mood: (t: string) => void, refreshAll: () => void, rows: Row[]) {
  h('h4', 'ls-sub', parent, 'Ship\'s stores');
  for (const k of ['wood', 'iron', 'cloth', 'powder'] as const) {
    const it = ITEMS[k]; const r = rowShell(parent, itemIcon(k, 40), it.name);
    const price = () => sellPrice(k, { island: ctx.id, day: G.day, sat: satOf(ctx.id, k), haggle: haggleState(shop.id).amount });
    const row: Row = {
      el: r.el,
      refresh() { r.val.textContent = price() + ' G'; r.sub.textContent = `${G.materials[k]} in the stores`; r.el.classList.toggle('dim', G.materials[k] <= 0); },
      act(n) { let s = 0; for (let i = 0; i < n && G.materials[k] > 0; i++) { G.materials[k]--; addGold(price()); addSat(ctx.id, k, -satStep(k)); s++; } if (s) { audio.sfx('coin', { vol: 0.7, rate: 1.1 }); mood(say(QUIPS.sell)); refreshAll(); } },
      detail() { itemDetail(det, k, `Sells from the ship's stores at ${price()} G.`); },
    };
    r.el.addEventListener('click', (e) => row.act(e.shiftKey ? 5 : 1)); r.el.addEventListener('focus', () => row.detail()); r.el.addEventListener('mouseenter', () => row.detail());
    rows.push(row);
  }
}

function serviceRow(ctx: LandCtx, shop: ShopDef, sv: ServiceDef, parent: HTMLElement, det: HTMLElement, mood: (t: string) => void, refreshAll: () => void): Row {
  const r = rowShell(parent, icon(sv.icon, 40, { cls: 'item' }), sv.label);
  r.el.classList.add('svc');
  const ship = G.ship;
  const repairCost = (frac: number) => { const per = PORTS[ctx.id]?.repair ?? 0.6; const pts = Math.min(ship.maxHp - ship.hp, Math.ceil(ship.maxHp * frac)); return { pts, cost: Math.max(0, Math.round(pts * per)) }; };
  const price = () => {
    const m = /^repair:([\d.]+)/.exec(sv.effect); const base = m ? repairCost(+m[1]).cost : sv.price;
    return Math.max(0, Math.round(base * (shop.markup ?? 1) * (1 - haggleState(shop.id).amount)));
  };
  const state = (): string => {
    const e = sv.effect;
    if (e.startsWith('repair:')) { const { pts } = repairCost(+e.slice(7)); return pts <= 0 ? 'hull sound' : `+${pts} hull (${ship.hp}/${ship.maxHp})`; }
    if (e === 'sails') return ship.damage.sails > 0.01 ? `sails ${Math.round((1 - ship.damage.sails) * 100)}%` : 'sails sound';
    if (e.startsWith('part:')) { const n = G.inventory.find((s) => s.id === e)?.qty ?? 0; return n ? `${n} crate${n > 1 ? 's' : ''} aboard` : 'part crate'; }
    if (e.startsWith('look:')) { const p = JSON.parse(e.slice(5)); const on = Object.entries(p).every(([k, v]) => JSON.stringify((G.captain.look as unknown as Record<string, unknown>)[k]) === JSON.stringify(v)); return on ? 'wearing it' : ''; }
    if (e.startsWith('animal:')) { const [, def] = e.split(':'); return G.companions.some((a) => a.def === def) ? 'one aboard' : ANIMALS[def]?.species ?? ''; }
    if (e.startsWith('supply:')) return `food ${G.food} · water ${G.water}`;
    if (e.startsWith('flag:')) return G.flags[e.slice(5)] ? 'owned' : '';
    return sv.desc.length > 60 ? sv.desc.slice(0, 58) + '...' : sv.desc;
  };
  const usable = () => {
    const e = sv.effect;
    if (e.startsWith('repair:')) return repairCost(+e.slice(7)).pts > 0;
    if (e === 'sails') return ship.damage.sails > 0.01;
    if (e.startsWith('flag:')) return !G.flags[e.slice(5)];
    if (e.startsWith('look:')) return state() !== 'wearing it';
    if (e === 'heal') return [G.captain, ...G.crew].some((c) => !c.dead && c.hp < c.maxHp);
    return true;
  };
  const row: Row = {
    el: r.el,
    refresh() { const p = price(); r.val.textContent = p ? p + ' G' : '-'; r.sub.textContent = state(); r.el.classList.toggle('dim', !usable()); r.el.classList.toggle('poor', G.gold < p); },
    act() {
      if (!usable()) { audio.sfx('ui_error', { vol: 0.5 }); mood(sv.effect.startsWith('repair') || sv.effect === 'sails' ? 'Nothing to fix. Don\'t tempt me.' : 'You\'ve already got that one.'); return; }
      const p = price(); if (G.gold < p) { mood(say(QUIPS.poor)); audio.sfx('ui_error', { vol: 0.5 }); flash(r.el, 'deny'); return; }
      addGold(-p); applyService(ctx, sv, mood); flash(r.el, 'sold'); refreshAll(); saveLand();
    },
    detail() {
      det.replaceChildren(icon(sv.icon, 64, { cls: 'item' }));
      const t = h('div', 'ls-d-text', det); h('div', 'ls-d-name', t, sv.label); h('div', 'ls-d-desc', t, sv.desc);
      if (sv.effect.startsWith('look:')) { // the captain, re-dressed
        const look = { ...G.captain.look, ...JSON.parse(sv.effect.slice(5)) };
        try { const c = portrait(look, { pose: 'bust', size: 128, bg: null, expression: 'grin' }); c.classList.add('ls-preview'); det.appendChild(c); } catch { /* studio busy */ }
      }
    },
  };
  r.el.addEventListener('click', () => row.act(1)); r.el.addEventListener('focus', () => row.detail()); r.el.addEventListener('mouseenter', () => row.detail());
  tip(r.el, { title: sv.label, body: sv.desc });
  return row;
}

function applyService(ctx: LandCtx, sv: ServiceDef, mood: (t: string) => void) {
  const e = sv.effect; const ship = G.ship;
  let m: RegExpExecArray | null;
  if ((m = /^repair:([\d.]+)/.exec(e))) { const pts = Math.min(ship.maxHp - ship.hp, Math.ceil(ship.maxHp * +m[1])); ship.hp += pts; if (+m[1] >= 1) { ship.damage.railings = []; ship.damage.floors = []; ship.damage.fire = []; ship.damage.flooded = []; } audio.sfx('wood_hit', { vol: 0.6 }); setTimeout(() => audio.sfx('wood_creak', { vol: 0.5 }), 300); mood('She\'ll float like she means it.'); toast(`Hull repaired: ${ship.hp}/${ship.maxHp}`, 'good'); return; }
  if (e === 'sails') { ship.damage.sails = 0; audio.sfx('cloth', { vol: 0.7 }); mood('New canvas. Try not to set it on fire.'); toast('Sails mended', 'good'); return; }
  if ((m = /^part:(\w+)/.exec(e))) { invAdd('part:' + m[1], 1); audio.sfx('wood_hit', { vol: 0.5 }); audio.sfx('rope_creak', { vol: 0.4, delay: 0.2 }); mood('Crate\'s on the pier. Your blueprint table will know what to do.'); toast(`Part crate: ${PARTS[m[1]]?.name ?? m[1]} (install at the blueprint table)`, 'good'); return; }
  if ((m = /^supply:(\d+):(\d+)/.exec(e))) { G.food += +m[1]; G.water += +m[2]; audio.sfx('wood_hit', { vol: 0.4 }); toast(`Galley stocked: food ${G.food}, water ${G.water}`, 'good'); return; }
  if (e.startsWith('look:')) { Object.assign(G.captain.look, JSON.parse(e.slice(5))); ctx.party.rebuildCaptain(); audio.sfx('cloth', { vol: 0.8 }); mood('Darling. Yes. Now THAT is a captain.'); return; }
  if ((m = /^animal:(\w+):(\w+)/.exec(e))) {
    const d = ANIMALS[m[1]]; const uid = m[1] + Date.now().toString(36);
    G.companions.push({ uid, def: m[1], name: m[2], level: 1, hp: d?.hp ?? 60, maxHp: d?.hp ?? 60, loyalty: 45, tamed: true, role: 'companion', injuries: [] });
    ctx.party.sync(); audio.sfx(d?.sound && d.sound in {} ? d.sound : 'beast', { vol: 0.6 }); toast(`${m[2]} the ${d?.name ?? m[1]} joins the crew!`, 'good'); return;
  }
  if (e === 'round') {
    for (const c of G.crew) c.morale = Math.min(100, c.morale + 6); G.renown += 1; G.relations.brindle = Math.min(100, (G.relations.brindle ?? 0) + 2);
    audio.sfx('crowd_cheer', { vol: 0.7 }); audio.sfx('glass_clink', { vol: 0.6, delay: 0.3 });
    for (const n of ctx.town.npcs) if (n.here && n.actor.pos.distanceTo(ctx.party.captain.pos) < 16) n.actor.play('cheer', { loop: false });
    mood('A ROUND FOR THE HOUSE! On the captain!'); toast('A round for the house! +morale, +renown', 'good'); return;
  }
  if (e === 'heal') { for (const c of [G.captain, ...G.crew]) if (!c.dead) c.hp = c.maxHp; audio.sfx('eat', { vol: 0.6 }); toast('The crew eat. Everyone feels better. Mostly.', 'good'); return; }
  if (e.startsWith('flag:')) { G.flags[e.slice(5)] = true; audio.sfx('paper_rustle', { vol: 0.7 }); toast(sv.label + ' acquired', 'good'); return; }
}
void input;
