// The deals board: today's contracts pinned on the harbour board (data/deals.ts via land state boardOffers()).
// Notices are paper slips (deliveries, escorts), WANTED posters (bounty hunts) and, after dark, the raccoon's
// unmarked notes (smuggling). Pick one: its contract unrolls as a scroll with terms, reward and a signature line;
// sign it and the slip is torn off the board into "Your Contracts". Cargo needs room in the hold.
import { G, toast } from '../core/state';
import { audio } from '../core/audio';
import { panel, button, h, icon, glyph, scroll, poster, type Panel, ui } from '../ui';
import { portrait } from '../chars/portrait';
import { DEAL, type DealTemplate, BOARD_SCRAPS } from '../data/deals';
import { ITEMS } from '../data/items';
import { ISLAND } from '../data/islands';
import { NPCS } from '../data/town';
import { particulars } from '../shipyard/rules';
import { boardOffers, openDeals, acceptDeal } from './state';
import { npcLook } from './npcs';
import { hints } from './bits';
import type { LandCtx } from './ctx';

const KIND: Record<DealTemplate['kind'], { stamp: string; icon: string }> = {
  deliver: { stamp: 'DELIVERY', icon: 'cargo' }, bounty: { stamp: 'BOUNTY', icon: 'wanted' },
  smuggle: { stamp: 'NO QUESTIONS', icon: 'lock' }, escort: { stamp: 'ESCORT', icon: 'ship' },
};
const isNight = () => G.hour >= 20 || G.hour < 5;
const placeName = (id: string) => ISLAND[id]?.name ?? id.replace(/_/g, ' ');
const fill = (t: DealTemplate) => t.text.replace('{days}', String(t.days)).replace('{to}', placeName(t.to)).replace('{qty}', String(t.cargo?.qty ?? '')).replace('{item}', ITEMS[t.cargo?.item ?? '']?.name ?? '').replace('{reward}', String(t.reward.gold));
/** cargo space: hold size (ship particulars) vs what is aboard */
function holdRoom() {
  let cap = 6; try { cap = particulars(G.ship, { aboard: G.crew.length + 1, giants: 0, companions: G.companions.length }).cargo; } catch { /* default hold */ }
  const used = G.cargo.reduce((a, c) => a + c.qty, 0);
  return { cap, used, free: cap - used };
}

export async function openBoard(ctx: LandCtx): Promise<void> {
  ctx.hold(true);
  let resolve!: () => void; const done = new Promise<void>((r) => (resolve = r));
  const P: Panel = panel({ title: ctx.id === 'port_brindle' ? 'Harbour Notices' : 'Notices', icon: 'scroll', skin: 'oak', width: 1280, height: Math.min(760, ui.height - 64), close: () => close(), veil: true, straps: true, cls: 'land-board' });
  const B = P.body;
  const cols = h('div', 'lb-cols', B);
  const cork = h('div', 'lb-cork', cols);
  const side = h('aside', 'lb-side on-paper', cols);
  h('h3', '', side, 'Your Contracts');
  const mine = h('div', 'lb-mine', side);
  const hold = h('div', 'lb-hold', side);
  hints(B, [[[glyph('confirm')], 'Read the notice'], [[glyph('cancel')], 'Step away']]);

  const draw = () => {
    cork.replaceChildren();
    const offers = boardOffers(ctx.id).filter((id) => !(DEAL[id]?.if === 'night') || isNight());
    if (!offers.length) h('div', 'lb-empty', cork, isNight() ? 'Nothing but pinholes. Come back tomorrow.' : 'Nothing but pinholes. The board fills up in the morning. Some notes only go up after dark.');
    offers.forEach((id, i) => { const t = DEAL[id]; if (t) cork.appendChild(note(t, i)); });
    // town life between the contracts: a couple of old scraps (not clickable)
    const scraps = BOARD_SCRAPS[ctx.id] ?? [];
    for (let j = 0; j < Math.min(scraps.length, Math.max(1, 5 - offers.length)); j++) {
      const sc = scraps[(G.day * 3 + j * 2) % scraps.length]; const el = h('div', 'lb-note lb-slip lb-scrap', cork);
      h('i', 'spr spr-nail lb-pin', el); h('div', 'lb-stamp', el, sc.title); h('div', 'lb-text', el, sc.text); h('div', 'lb-client', el, sc.by);
      el.style.setProperty('--tilt', `${((j * 53 + 5) % 9) - 4}deg`); el.style.setProperty('--i', String(offers.length + j));
    }
    mine.replaceChildren();
    const open = openDeals();
    if (!open.length) h('div', 'lb-none', mine, 'No contracts signed. A free captain. For now.');
    for (const [, d] of open) {
      const t = DEAL[d.tpl]; if (!t) continue;
      const r = h('div', 'lb-c', mine); r.appendChild(icon(KIND[t.kind].icon, 32, { finish: 'ink' }));
      const m = h('div', 'lb-c-main', r); h('div', 'lb-c-t', m, t.title);
      const left = d.due - G.day;
      h('div', 'lb-c-s', m, t.kind === 'bounty' ? `Find ${t.target?.name ?? 'the target'}  ·  ${left > 0 ? left + ' days left' : 'due today'}` : `To ${placeName(t.to)}  ·  ${left > 0 ? left + ' days left' : 'due today'}`);
      if (left <= 1) r.classList.add('late');
    }
    const hr = holdRoom(); hold.textContent = `Hold: ${hr.used} / ${hr.cap} cargo`;
  };

  const note = (t: DealTemplate, i: number): HTMLElement => {
    const k = KIND[t.kind];
    let el: HTMLElement;
    if (t.kind === 'bounty' && t.target) {
      const npc = Object.values(NPCS).find((n) => n.foe === t.target!.foe);
      let face: HTMLCanvasElement | null = null; try { face = npc ? portrait(npcLook(npc), { pose: 'bust', size: 140, bg: null, expression: 'angry' }) : null; } catch { face = null; }
      const p = poster({ name: t.target.name, reward: t.reward.gold, portrait: face, title: 'WANTED', sub: 'ROUGHED UP', size: 'sm', label: t.client, focusable: true, seed: i * 7 + 3 });
      el = p.el; el.classList.add('lb-note', 'lb-poster');
    } else {
      el = h('button', 'lb-note lb-slip focusable ui-block' + (t.kind === 'smuggle' ? ' dark' : '')); (el as HTMLButtonElement).type = 'button';
      h('i', 'spr spr-nail lb-pin', el);
      h('div', 'lb-stamp', el, k.stamp);
      h('div', 'lb-title', el, t.title);
      h('div', 'lb-text', el, fill(t));
      const f = h('div', 'lb-foot', el);
      const g = h('span', 'lb-gold', f); g.appendChild(icon('gold', 32)); h('b', '', g, t.reward.gold + ' G');
      if (t.reward.bounty) { const b = h('span', 'lb-bnt', f); b.appendChild(icon('bounty', 32)); h('b', '', b, '+' + t.reward.bounty); }
      h('span', 'lb-days', f, `${t.days} days`);
      h('div', 'lb-client', el, t.client);
    }
    el.style.setProperty('--tilt', `${((i * 37) % 7) - 3}deg`);
    el.style.setProperty('--i', String(i));
    el.addEventListener('click', () => void read(t, el));
    return el;
  };

  async function read(t: DealTemplate, el: HTMLElement) {
    const k = KIND[t.kind];
    const s = scroll({ title: t.title, kind: 'deal', width: 600, seed: t.id.length * 13, nav: { onBack: () => finish(false) } });
    s.para(fill(t));
    const terms: string[] = [];
    if (t.cargo) terms.push(`Carry ${t.cargo.qty} x ${ITEMS[t.cargo.item]?.name ?? t.cargo.item} to ${placeName(t.to)}. It is loaded when you sign.`);
    if (t.kind === 'escort') terms.push(`Keep the ${t.client} afloat until she makes ${placeName(t.to)}.`);
    if (t.kind === 'bounty' && t.target) terms.push(`Find ${t.target.name}${t.target.hours ? ' after dark' : ''} and make them see reason.`);
    terms.push(`Within ${t.days} days (by day ${G.day + t.days}).`);
    terms.push(`If it goes wrong: ${t.fail.text}`);
    s.terms(terms);
    s.reward({ gold: t.reward.gold, bounty: t.reward.bounty, items: (t.reward.items ?? []).map((x) => ({ icon: ITEMS[x.id]?.icon ?? 'chest', label: `${x.qty} ${ITEMS[x.id]?.name ?? x.id}` })) });
    s.signature([G.captain.name, t.client]);
    const row = h('div', 'lb-sign-row', s.body);
    const room = holdRoom(); const needs = t.cargo?.qty ?? 0; const fits = needs <= room.free;
    const sign = button(fits ? 'Sign' : `No room (${room.free} free)`, () => void finish(true), { style: 'brass', icon: k.icon === 'lock' ? 'quill' : 'quill', glyph: 'confirm' });
    if (!fits) (sign as HTMLButtonElement).disabled = true;
    const no = button('Not now', () => void finish(false), { style: 'paper', icon: 'back', glyph: 'cancel' });
    row.append(sign, no);
    audio.sfx('scroll_open', { vol: 0.7 });
    await s.unroll();
    let closing = false;
    async function finish(ok: boolean) {
      if (closing) return; closing = true;
      if (ok) {
        const id = acceptDeal(t.id, ctx.id);
        if (id) {
          audio.sfx('stamp', { vol: 0.9 }); audio.sfx('paper_rustle', { vol: 0.6, delay: 0.25 });
          toast(`Contract signed: ${t.title}${t.cargo ? `. ${t.cargo.qty} ${ITEMS[t.cargo.item]?.name ?? ''} loaded` : ''}`, 'gold');
          el.classList.add('torn');
        }
      }
      await s.roll(); s.destroy();
      if (ok) { await new Promise((r) => setTimeout(r, 420)); draw(); }
      (cork.querySelector('.lb-note') as HTMLElement | null)?.focus();
    }
  }

  draw();
  P.footer(button('Step away', () => close(), { style: 'wood', icon: 'back', glyph: 'cancel' }));
  audio.sfx('paper_rustle', { vol: 0.6 });
  await P.open();
  async function close() { await P.close(); ctx.hold(false); resolve(); }
  return done;
}
