// Tavern recruits: today's hopefuls (CREW_POOL members not aboard, land state recruitsToday) sit in the tavern.
// Talk to one for their story (bio, dream, fear in their own words), or ask the barkeep who is looking for a ship.
// Their papers are a wanted-poster card: portrait, name, dream and fear, stats, hire cost. The crew cap is the
// ship's bunks (shipyard particulars: hammocks + the captain's cot + the bosun's locker).
import { G, addGold, toast } from '../core/state';
import { audio } from '../core/audio';
import { panel, button, h, icon, glyph, poster, dialogue, type Panel, ui } from '../ui';
import { portrait } from '../chars/portrait';
import { CREW_POOL, type CrewTemplate } from '../data/crew';
import { HIRE_BASE, HIRE_RACE } from '../data/shops';
import { RACES } from '../data/races';
import { particulars } from '../shipyard/rules';
import { crewFromTemplate } from '../game/newgame';
import { recruitsToday, saveLand } from './state';
import { hints } from './bits';
import type { LandCtx } from './ctx';
import type { NpcActor } from './npcs';

const JOB: Record<string, string> = { cook: 'Cook', shipwright: 'Shipwright', gunner: 'Gunner', navigator: 'Navigator', lookout: 'Lookout', doctor: 'Ship\'s doctor', quartermaster: 'Quartermaster', bosun: 'Bosun', musician: 'Musician', fighter: 'Fighter', captain: 'Captain' };
const ROLE: Record<string, string> = { support: 'Support', tank: 'Tank', striker: 'Striker', ranged: 'Ranged', skirmisher: 'Skirmisher', leader: 'Leader', healer: 'Healer', brawler: 'Brawler' };

/** the hire fee: base x race x how much they bring */
export function hireCost(t: CrewTemplate) {
  const sum = (t.stats?.str ?? 5) + (t.stats?.agi ?? 5) + (t.stats?.grit ?? 5) + (t.stats?.wit ?? 5);
  return Math.round((HIRE_BASE * (HIRE_RACE[t.race] ?? 1) * (0.5 + sum / 40)) / 5) * 5;
}
/** bunks aboard (hard crew cap, captain included) */
export function crewRoom() {
  const aboard = G.crew.filter((c) => !c.dead).length + 1;
  let cap = 6;
  try { cap = particulars(G.ship, { aboard, giants: G.crew.filter((c) => c.race === 'giant').length, companions: G.companions.length }).bunks; } catch { /* default */ }
  return { aboard, cap, free: cap - aboard };
}

/** talk to a recruit sitting in the tavern */
export async function recruitTalk(ctx: LandCtx, n: NpcActor): Promise<void> {
  const t = CREW_POOL.find((c) => c.id === n.recruit); if (!t) return;
  ctx.hold(true);
  const a = n.actor; a.stopWalk(); a.hush();
  ctx.party.captain.face(a.pos); ctx.frame(a, ctx.party.captain);
  const first = t.personality.split('.')[0];
  const lines = [
    { who: t.id, text: `${t.name}. ${t.title.replace(/^the /, 'They call me the ')}. ${first}.`, mood: 'neutral' },
    { who: t.id, text: 'You\'ve got the look of someone with a boat. Do you have a boat? Tell me you have a boat.', mood: 'smile', choices: [
      { text: 'What\'s your story?', set: { __pick: 0 } }, { text: `Show me your papers. (${hireCost(t)} G)`, set: { __pick: 1 } }, { text: 'Not today.', set: { __pick: 2 } }] },
  ];
  const r = await dialogue.play(lines, { onLine: (L) => { if (L.mood) a.expression(L.mood, 3); a.talking = true; } });
  a.talking = false; delete G.flags.__pick;
  if (r.last === 0) {
    await dialogue.play([
      { who: t.id, text: t.bio, mood: 'neutral' },
      { who: t.id, text: `What I want? ${t.dream}`, mood: 'happy' },
      { who: t.id, text: `What I'm afraid of? ...${t.fear.charAt(0).toLowerCase() + t.fear.slice(1)}`, mood: 'sad' },
      { who: t.id, text: 'So. Got a bunk for me?', mood: 'smile', choices: [{ text: `Show me your papers. (${hireCost(t)} G)` }, { text: 'Maybe later.' }] },
    ], { onLine: (L) => { if (L.mood) a.expression(L.mood, 3); a.talking = true; } }).then((x) => { a.talking = false; if (x.last === 0) r.last = 1; });
  }
  ctx.frame(null);
  if (r.last === 1) await openRecruits(ctx, t.id);
  ctx.hold(false);
}

/** the recruit papers: all of today's hopefuls, or just one */
export async function openRecruits(ctx: LandCtx, only?: string): Promise<void> {
  ctx.hold(true);
  let resolve!: () => void; const done = new Promise<void>((r) => (resolve = r));
  const ids = only ? [only] : recruitsToday(ctx.id);
  const P: Panel = panel({ title: only ? 'Papers' : 'Looking for a Ship', icon: 'crew', skin: 'wood', width: only ? 760 : 1280, height: Math.min(720, ui.height - 64), close: () => close(), veil: true, straps: true, cls: 'land-recruits' });
  const B = P.body;
  const room = h('div', 'lr-room', B);
  const row = h('div', 'lr-row' + (only ? ' one' : ''), B);
  const refreshRoom = () => { const c = crewRoom(); room.replaceChildren(icon('crew', 32), h('span', '', undefined, `Bunks aboard ${G.ship.name}: ${c.aboard} / ${c.cap}`), h('span', 'lr-gold', undefined, `${G.gold} G`)); room.classList.toggle('full', c.free <= 0); };
  refreshRoom();
  if (!ids.length) h('div', 'lr-empty on-paper', row, 'Nobody\'s looking for a ship today. Try tomorrow, or try being more famous.');
  for (const id of ids) {
    const t = CREW_POOL.find((c) => c.id === id); if (!t) continue;
    const card = h('div', 'lr-card on-paper', row);
    let face: HTMLCanvasElement | null = null; try { face = portrait(t.look, { pose: 'bust', size: 220, bg: null, expression: 'smile' }); } catch { face = null; }
    const cost = hireCost(t);
    const p = poster({ name: t.name, reward: cost, portrait: face, title: 'SEEKS A SHIP', sub: t.title.toUpperCase(), size: 'sm', label: `${RACES[t.race]?.name ?? t.race} · ${JOB[t.job] ?? t.job}`, seed: id.length * 31 });
    card.appendChild(p.el);
    const file = h('div', 'lr-file', card);
    h('div', 'lr-name', file, t.name);
    h('div', 'lr-sub', file, `${JOB[t.job] ?? t.job} · ${ROLE[t.role] ?? t.role}`);
    const q = (k: string, v: string) => { const d = h('div', 'lr-q', file); h('b', '', d, k); h('span', '', d, v); };
    q('Dream', t.dream); q('Fear', t.fear);
    const st = h('div', 'lr-stats', file);
    for (const [k, lab] of [['str', 'Str'], ['agi', 'Agi'], ['grit', 'Grit'], ['wit', 'Wit']] as const) {
      const s = h('div', 'lr-stat', st); h('span', 'lr-sl', s, lab); const pip = h('span', 'lr-pips', s);
      const v = t.stats?.[k] ?? 5; for (let i = 0; i < 10; i++) h('i', i < v ? 'on' : '', pip);
    }
    const hire = button(`Hire (${cost} G)`, () => void doHire(t, card, hire as HTMLButtonElement), { style: 'brass', icon: 'gold', glyph: 'confirm' }) as HTMLButtonElement;
    file.appendChild(hire);
    const why = h('div', 'lr-why', file);
    const c = crewRoom();
    if (c.free <= 0) { hire.disabled = true; why.textContent = 'No bunk free. The shipwright sells hammocks.'; }
    else if (G.gold < cost) { hire.disabled = true; why.textContent = 'Not enough gold.'; }
  }
  hints(B, [[[glyph('confirm')], 'Hire'], [[glyph('cancel')], 'Back']]);
  P.footer(button('Back', () => close(), { style: 'wood', icon: 'back', glyph: 'cancel' }));
  audio.sfx('paper_rustle', { vol: 0.6 });
  await P.open();

  async function doHire(t: CrewTemplate, card: HTMLElement, btn: HTMLButtonElement) {
    const cost = hireCost(t); const c = crewRoom();
    if (c.free <= 0 || G.gold < cost) { audio.sfx('ui_error', { vol: 0.6 }); return; }
    addGold(-cost);
    const m = crewFromTemplate(t); G.crew.push(m);
    const npc = ctx.town.byId('recruit:' + t.id);
    const from = npc?.actor.pos.clone();
    if (npc) ctx.town.drop(npc);
    ctx.party.sync(false, from ? { [m.id]: from } : undefined);
    saveLand();
    audio.sfx('stinger_reward', { vol: 0.7 }); audio.sfx('glass_clink', { vol: 0.5, delay: 0.4 });
    card.classList.add('hired'); btn.disabled = true; h('div', 'lr-stamp', card, 'HIRED');
    refreshRoom();
    toast(`${t.name} joins the crew of ${G.ship.name}!`, 'good');
    const f = ctx.party.followers.find((x) => x.id === m.id);
    if (f) { f.actor.say(t.barks.hire, 4.5); f.actor.play('cheer', { loop: false }); }
    // every other card re-checks the bunks
    for (const b of row.querySelectorAll<HTMLButtonElement>('.lr-card:not(.hired) button')) { if (crewRoom().free <= 0) b.disabled = true; }
  }
  async function close() { await P.close(); ctx.hold(false); resolve(); }
  return done;
}
