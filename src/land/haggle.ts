// Haggling: a personality check across the counter. Five tactics (data/economy.ts HAGGLE_TACTICS) against the
// keeper's profile (data/town.ts HaggleProfile: greed, likes, hates). The captain's wit, a sharp-tongued crewmate
// and your bounty (for threats) shift the odds; a sharp captain can read the keeper's tells. Three tries a day per
// shop; the result is today's discount (or an annoyed premium) on every price in that shop.
import { G } from '../core/state';
import { audio } from '../core/audio';
import { panel, button, h, glyph, type Panel } from '../ui';
import { portrait } from '../chars/portrait';
import { haggleRoll, HAGGLE_TACTICS } from '../data/economy';
import type { ShopDef } from '../data/shops';
import type { NpcDef, HaggleTactic } from '../data/town';
import { haggleState, saveLand } from './state';
import { npcLook } from './npcs';
import { hints } from './bits';
import type { LandCtx } from './ctx';

const MAX_TRIES = 3;
const TELL_LIKE: Record<HaggleTactic, string> = {
  flatter: 'keeps straightening the sign when you look at it', bluff: 'keeps glancing down the pier at the competition',
  lowball: 'has a lot of stock and a worried look', charm: 'hums along when you smile', threaten: 'flinches at loud noises',
};
const TELL_HATE: Record<HaggleTactic, string> = {
  flatter: 'rolls their eyes at compliments', bluff: 'knows every price on the island by heart', lowball: 'takes numbers personally',
  charm: 'has heard every line twice', threaten: 'keeps something heavy under the counter',
};
const say = (a: string[]) => a[Math.floor(Math.random() * a.length)];

/** odds helpers (shared with the tooltip) */
function crewBonus() {
  let b = 0;
  if (G.crew.some((c) => c.id === 'mags' && !c.dead)) b += 0.12;           // the quartermaster leans on the counter
  if (G.crew.some((c) => !c.dead && (c.stats?.wit ?? 0) >= 7)) b += 0.05;
  return b;
}
const wit = () => G.captain.stats?.wit ?? 5;
/** can the captain read this keeper? (wit + the crew's best wit) */
const canRead = () => wit() + Math.max(0, ...G.crew.filter((c) => !c.dead).map((c) => c.stats?.wit ?? 0)) / 2 >= 8;

export async function openHaggle(ctx: LandCtx, shop: ShopDef, keeper: NpcDef): Promise<void> {
  const prof = keeper.haggle; if (!prof) return;
  const hs = haggleState(shop.id);
  let resolve!: () => void; const done = new Promise<void>((r) => (resolve = r));
  const P: Panel = panel({ title: 'Haggle', icon: 'trade', skin: 'leather', width: 900, height: 600, close: () => close(), veil: false, cls: 'land-haggle', nav: { onBack: () => close() } });
  const B = P.body;
  const top = h('div', 'lg-top', B);
  const cam = h('div', 'lg-cameo', top);
  const faces: Record<string, HTMLCanvasElement | null> = {};
  const face = (expr: string) => { if (!(expr in faces)) { try { faces[expr] = portrait(npcLook(keeper), { pose: 'bust', size: 176, bg: null, expression: expr }); } catch { faces[expr] = null; } } const c = faces[expr]; if (c) cam.replaceChildren(c); };
  face('neutral');
  const info = h('div', 'lg-info', top);
  h('div', 'lg-name', info, keeper.name); h('div', 'lg-title', info, keeper.title ?? '');
  const read = h('div', 'lg-read', info);
  if (canRead()) read.textContent = `${keeper.name.split(' ')[0]} ${TELL_LIKE[prof.likes[0]]}${prof.hates[0] ? ', and ' + TELL_HATE[prof.hates[0]] : ''}.`;
  else read.textContent = `Hard to read. ${prof.greed > 0.55 ? 'Looks like a skinflint.' : prof.greed < 0.3 ? 'Looks soft-hearted.' : 'Looks like they know their prices.'}`;
  const standing = h('div', 'lg-standing', info);
  const pips = h('div', 'lg-pips', info);
  // the exchange
  const talk = h('div', 'lg-talk on-paper', B);
  const capL = h('div', 'lg-line cap', talk); const keepL = h('div', 'lg-line keep', talk);
  const stamp = h('div', 'lg-stamp', talk);
  capL.textContent = ''; keepL.textContent = `"${say(['Well? Make your offer.', 'Go on then. Dazzle me.', 'I\'m listening. Briefly.'])}"`;
  // tactics
  const row = h('div', 'lg-tactics', B);
  const btns: HTMLButtonElement[] = [];
  for (const t of HAGGLE_TACTICS) {
    const b = button(t.label, () => void attempt(t.id), { style: 'wood', icon: t.icon }) as HTMLButtonElement;
    b.classList.add('lg-t'); const odds = h('span', 'lg-odds', b); b.dataset.t = t.id; row.appendChild(b); btns.push(b);
    (b as unknown as { _odds: HTMLElement })._odds = odds;
  }
  hints(B, [[[glyph('confirm')], 'Try a tactic'], [[glyph('cancel')], 'Back to the counter']]);
  P.footer(button('Done', () => close(), { style: 'brass', icon: 'check', glyph: 'cancel' }));

  const liked = (t: string) => prof.likes.includes(t as HaggleTactic), hated = (t: string) => prof.hates.includes(t as HaggleTactic);
  const refresh = () => {
    const left = Math.max(0, MAX_TRIES - hs.tries);
    standing.textContent = hs.amount > 0 ? `Today: ${Math.round(hs.amount * 100)}% off` : hs.amount < 0 ? `Today: annoyed, +${Math.round(-hs.amount * 100)}%` : 'Today: full price';
    standing.className = 'lg-standing' + (hs.amount > 0 ? ' good' : hs.amount < 0 ? ' bad' : '');
    pips.replaceChildren(h('span', 'lg-pl', undefined, 'Patience'));
    for (let i = 0; i < MAX_TRIES; i++) pips.appendChild(h('i', 'lg-pip' + (i < left && !hs.done ? ' on' : '')));
    const r = canRead();
    for (const b of btns) {
      const t = b.dataset.t!; const odds = (b as unknown as { _odds: HTMLElement })._odds;
      const c = haggleRoll({ greed: prof.greed, liked: r && liked(t), hated: r && hated(t), wit: wit(), crewBonus: crewBonus(), bounty: G.bounty, tactic: t, tries: hs.tries, roll: 1 }).chance;
      odds.textContent = `${Math.round(c * 100)}%${r ? '' : '?'}`;
      b.disabled = !!hs.done || hs.tries >= MAX_TRIES;
    }
  };
  refresh();
  await P.open();
  let busy = false;

  async function attempt(t: HaggleTactic) {
    if (busy || hs.done || hs.tries >= MAX_TRIES) return;
    busy = true;
    const T = HAGGLE_TACTICS.find((x) => x.id === t)!;
    const r = haggleRoll({ greed: prof.greed, liked: liked(t), hated: hated(t), wit: wit(), crewBonus: crewBonus(), bounty: G.bounty, tactic: t, tries: hs.tries, roll: Math.random() });
    hs.tries++; hs.amount = Math.max(-0.15, Math.min(0.35, hs.amount + r.amount)); if (hs.tries >= MAX_TRIES) hs.done = true; saveLand();
    stamp.className = 'lg-stamp'; keepL.textContent = '';
    capL.textContent = `"${T.line}"`; capL.classList.remove('pop'); void capL.offsetWidth; capL.classList.add('pop');
    audio.sfx('ui_tick', { vol: 0.5 }); ctx.party.captain.play(t === 'threaten' ? 'point' : t === 'charm' ? 'bow' : t === 'flatter' ? 'wave' : 'shrug', { loop: false });
    await new Promise((res) => setTimeout(res, 900));
    const k = ctx.town.byId(keeper.id)?.actor;
    if (r.win) { face('grin'); keepL.textContent = `"${say(prof.win)}"`; audio.sfx('coin', { vol: 0.8 }); audio.sfx('laugh', { vol: 0.35, delay: 0.15 }); k?.play('laugh', { loop: false }); stamp.textContent = `-${Math.round(r.amount * 100)}%`; stamp.classList.add('on', 'win'); }
    else { face('angry'); keepL.textContent = `"${hs.done ? prof.done : say(prof.lose)}"`; audio.sfx('ui_error', { vol: 0.6 }); audio.sfx('grunt', { vol: 0.35, delay: 0.1 }); k?.play(hated(t) ? 'facepalm' : 'wave_off', { loop: false }); stamp.textContent = r.amount < 0 ? `+${Math.round(-r.amount * 100)}%` : 'NO'; stamp.classList.add('on', 'lose'); }
    if (hs.done && r.win) keepL.textContent += `  "${prof.done}"`;
    keepL.classList.remove('pop'); void keepL.offsetWidth; keepL.classList.add('pop');
    refresh(); busy = false;
    if (hs.done) (P.foot.querySelector('button') as HTMLButtonElement | null)?.focus();
  }
  async function close() { await P.close(); resolve(); }
  return done;
}
