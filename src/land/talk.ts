// Conversations on foot. One dialogue box for the whole talk: the greeting ends on the topic menu (data/town.ts
// NpcDef.topics), a picked topic's lines are spliced into the running conversation, then the menu again ("Anything
// else?") until a topic ends it. Small actions happen in the flow (gifts, healing, tips, flags); actions with their
// own UI (shop, deals board, recruits, poster board, rest, fights, sailing) run after the box closes.
// The camera frames a two-shot, speakers play the line's anim + mood, the captain's mouth moves on their lines.
import { G, addGold, invAdd, toast } from '../core/state';
import { audio } from '../core/audio';
import { dialogue } from '../ui';
import type { DialogueLine } from '../data/types';
import { WIT, type NpcDef, type Topic } from '../data/town';
import { ITEMS } from '../data/items';
import { todayFlag, met, saveLand } from './state';
import type { LandCtx } from './ctx';
import type { NpcActor } from './npcs';
import type { Actor } from './actor';
import { openShop } from './shop';
import { openBoard } from './board';
import { openRecruits, recruitTalk } from './tavern';
import { openSaveBoard } from './saveboard';

type Line = DialogueLine & { __s?: 1; __act?: string };
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const clone = (l: DialogueLine): Line => ({ ...l });
const EXTERNAL = /^(shop|deals|recruit|fight|rest|save|sail|wit):?/;
const MORE: Record<NpcDef['role'], string[]> = {
  elder: ['Anything else, sprout?', 'Hm? Still here? Good. What else?'], keeper: ['Anything else catch your eye?', 'What else can I do for you?'],
  barkeep: ['Anything else, love?', 'What else?'], official: ['Next item on the agenda?', 'Anything further, for the record?'],
  townsfolk: ['Something else?'], tough: ['Well?', 'Still standing there?'], kid: ['What? WHAT? Ask me something!'],
  busker: ['Another request?'], guard: ['Anything else, captain?'],
};

/** topic / line conditions: 'day' 'night' 'flag:<k>' (k ending in _today = today's flag) 'crew:<id>' 'gold>=<n>' 'bounty>=<n>' ..., '!' negates, '&' joins */
export function cond(c: string | undefined): boolean {
  if (!c) return true;
  return c.split('&').every((x) => {
    let s = x.trim(), neg = false; if (s[0] === '!') { neg = true; s = s.slice(1); }
    let r = true; const i = s.indexOf(':'); const k = i < 0 ? s : s.slice(0, i), v = i < 0 ? '' : s.slice(i + 1);
    if (s === 'day') r = G.hour >= 6 && G.hour < 18;
    else if (s === 'night') r = !(G.hour >= 6 && G.hour < 18);
    else if (k === 'flag') r = v.endsWith('_today') ? !!todayFlag(v) : !!G.flags[v];
    else if (k === 'crew') r = G.crew.some((m) => m.id === v && !m.dead);
    else { const m = /^(bounty|gold|renown|day)>=(\d+)$/.exec(s); if (m) r = (G as unknown as Record<string, number>)[m[1]] >= +m[2]; }
    return neg ? !r : r;
  });
}
/** wit check odds: captain wit + the sharpest crew tongue + renown vs the check */
export function witChance(dc: number) {
  const capW = G.captain.stats?.wit ?? 5;
  const best = Math.max(0, ...G.crew.filter((c) => !c.dead).map((c) => c.stats?.wit ?? 0));
  return Math.max(0.08, Math.min(0.9, 0.42 + (capW - dc) * 0.08 + (best >= 7 ? 0.1 : 0) + Math.min(0.1, G.renown * 0.004)));
}

/** talk to a townsperson (recruits have their own interview) */
export async function talkTo(ctx: LandCtx, n: NpcActor): Promise<void> {
  if (n.recruit) return recruitTalk(ctx, n);
  const def = n.def; if (!def) return;
  ctx.hold(true);
  const a = n.actor, cap = ctx.party.captain;
  const seated = /sit|sleep/.test(a.state);
  const asleep = a.state === 'sleep';
  a.stopWalk(); a.talking = false; a.hush();
  if (!seated) a.face(cap.pos);
  cap.face(a.pos); cap.hush();
  ctx.frame(a, cap);
  // wake up for it
  if (asleep) { a.setState('sit_idle'); }

  const first = met(def.id) === 0; met(def.id, true);
  const greet: Line[] = (first || !def.barks.near?.length ? def.greet : [{ who: def.id, text: pick(def.barks.near), mood: 'smile' }]).map(clone);
  if (asleep) greet.unshift({ who: def.id, text: 'Zzz... hnk. Wha-? Oh. It\'s you. I was resting my eyes. Both of them.', mood: 'sleepy' });

  let cur: { t: Topic; i: number }[] = [];
  const menu = () => def.topics.map((t, i) => ({ t, i })).filter(({ t, i }) => cond(t.if) && !(t.once && G.flags[`talk:${def.id}:${i}`]));
  const ask = (L: Line) => {
    cur = menu();
    L.choices = cur.map((m, k) => ({ text: label(m.t), set: { __pick: k } }));
    return L;
  };
  const lines: Line[] = [...greet];
  ask(lines[lines.length - 1]); lines.push({ who: def.id, text: '', __s: 1 });
  let after: string | null = null;

  const speakers = (who: string): Actor | null => who === def.id ? a : who === 'cap' ? cap : ctx.party.followers.find((f) => f.id === who)?.actor ?? ctx.town.byId(who)?.actor ?? null;
  let speaking: Actor | null = null;
  const onLine = (L: Line, i: number) => {
    if (L.__s) {
      const k = G.flags.__pick as number; delete G.flags.__pick;
      const item = cur[k];
      if (!item) { L.text = ''; dialogue.abort(); return; }
      const t = item.t;
      if (t.once) G.flags[`talk:${def.id}:${item.i}`] = true;
      const body = (t.lines ?? []).map(clone);
      const ext = !!t.do && EXTERNAL.test(t.do);
      if (ext) after = t.do!;
      const tail: Line[] = [];
      if (!t.end && !ext) tail.push(ask({ who: def.id, text: pick(MORE[def.role] ?? MORE.townsfolk), mood: 'neutral' }), { who: def.id, text: '', __s: 1 });
      if (t.do && !ext) { if (body.length) body[body.length - 1].__act = t.do; else act(ctx, def, t.do); }
      const all = [...body, ...tail];
      delete L.__s;
      if (!all.length) { L.text = ''; dialogue.abort(); return; }
      Object.assign(L, all[0]); lines.splice(i + 1, 0, ...all.slice(1));
    }
    if (L.__act) { const x = L.__act; delete L.__act; act(ctx, def, x); }
    // the speaker acts the line
    if (speaking) speaking.talking = false;
    const s = speakers(L.who); speaking = s;
    if (s) { s.talking = true; if (L.anim) s.play(L.anim, { loop: false }); if (L.mood) s.expression(L.mood, 3.5); }
  };
  try { await dialogue.play(lines, { onLine }); }
  finally {
    if (speaking) speaking.talking = false;
    delete G.flags.__pick;
    if (asleep && !after) a.setState('sleep');
    ctx.frame(null);
    saveLand();
  }
  if (after) await runAfter(ctx, n, after);
  ctx.hold(false);
}

/** topic label with the odds of a wit check */
function label(t: Topic) {
  const m = t.do && /^wit:(\w+)/.exec(t.do);
  if (m && WIT[m[1]]) return `${t.label}  (wit ${Math.round(witChance(WIT[m[1]].dc) * 100)}%)`;
  const r = t.do && /^rest:\d+:(\d+)/.exec(t.do);
  if (r) return `${t.label}  (${r[1]} G)`;
  return t.label;
}

/** small things that happen inside the conversation */
function act(ctx: LandCtx, def: NpcDef, d: string) {
  const [k, a1, a2] = d.split(':');
  // a topic gated on '!flag:x_today' marks x_today when it happens
  for (const t of def.topics) if (t.do === d && t.if) for (const m of t.if.matchAll(/!flag:(\w+_today)/g)) todayFlag(m[1], 1);
  switch (k) {
    case 'gift': { const q = +(a2 ?? 1); invAdd(a1, q); audio.sfx('leather', { vol: 0.7 }); toast(`+${q} ${ITEMS[a1]?.name ?? a1}`, 'good'); break; }
    case 'heal': {
      for (const c of [G.captain, ...G.crew]) if (!c.dead) { c.hp = c.maxHp; c.injuries = (c.injuries ?? []).filter((x) => (x as { permanent?: boolean }).permanent); }
      for (const an of G.companions) an.hp = an.maxHp;
      audio.sfx('heal', { vol: 0.7 }); toast('The crew are patched up.', 'good');
      for (const f of ctx.party.followers) if (!f.actor.beast) f.actor.play('flex', { loop: false });
      break;
    }
    case 'pay': { const g = +a1; if (G.gold >= g) { addGold(-g); audio.sfx('coin', { vol: 0.8 }); todayFlag('paid_' + def.id, 1); } else audio.sfx('ui_error', { vol: 0.5 }); break; }
    case 'flag': G.flags[a1] = true; break;
  }
}

/** actions with their own UI / scene change, after the box closes */
async function runAfter(ctx: LandCtx, n: NpcActor, d: string) {
  const def = n.def!; const [k, a1, a2] = d.split(':');
  switch (k) {
    case 'shop': return openShop(ctx, a1);
    case 'deals': return openBoard(ctx);
    case 'recruit': return openRecruits(ctx);
    case 'save': return openSaveBoard(ctx);
    case 'sail': return ctx.leave();
    case 'fight': { await ctx.fight(a1, { npc: n }); return; }
    case 'rest': {
      const price = +(a2 ?? 0);
      if (price && G.gold < price) { await dialogue.play([{ who: def.id, text: 'No coin, no bed, love. The floor is free. The floor also has opinions.', mood: 'smile' }]); return; }
      if (price) { addGold(-price); audio.sfx('coin', { vol: 0.7 }); }
      return ctx.rest(+a1, def.role === 'barkeep' ? 'A room upstairs at the Laughing Rib' : 'You rest a while');
    }
    case 'wit': {
      const w = WIT[a1]; if (!w) return;
      const ok = Math.random() < witChance(w.dc);
      ctx.hold(true); ctx.frame(n.actor, ctx.party.captain);
      await dialogue.play([...w.try, ...(ok ? w.win : w.lose)].map(clone), { onLine: (L) => { const s = L.who === 'cap' ? ctx.party.captain : L.who === def.id ? n.actor : null; if (s) { if (L.anim) s.play(L.anim, { loop: false }); if (L.mood) s.expression(L.mood, 3); } } });
      ctx.frame(null); ctx.hold(false);
      if (ok) { todayFlag('paid_' + def.id, 1); G.renown += 1; audio.sfx('stinger_reward', { vol: 0.6 }); toast('Talked your way out. +1 renown', 'good'); }
      else if (def.foe) await ctx.fight(def.foe, { npc: n });
      return;
    }
  }
}
