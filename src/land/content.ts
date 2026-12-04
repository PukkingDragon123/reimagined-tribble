// What there is to do on each island besides talking: the dock (back aboard), the save shrine (the Ledger), the
// deals board, and island things (Mercy Rock: Grandpa's turnips, the well, the lighthouse plaque, the signpost;
// Port Brindle: the Brine Boys' toll after dark, the training hall). Built on the resolved sites (src/land/sites.ts).
import * as THREE from 'three';
import { G, invAdd, toast } from '../core/state';
import { audio } from '../core/audio';
import { modes } from '../core/modes';
import { dialogue, confirm } from '../ui';
import { LANDS } from '../data/town';
import { ISLAND } from '../data/islands';
import { todayFlag, isKO } from './state';
import { openSaveBoard } from './saveboard';
import { openBoard } from './board';
import type { LandCtx } from './ctx';

const say = (lines: { who: string; text: string; mood?: string }[]) => dialogue.play(lines);

export function setupContent(ctx: LandCtx): (dt: number) => void {
  const S = ctx.sites, I = ctx.interact, land = LANDS[ctx.id];
  const at = (id: string) => S.get(id)?.pos ?? null;
  const ticks: ((dt: number) => void)[] = [];

  // ---- the dock: back aboard
  const dock = at('dock');
  if (dock) I.add({ id: 'dock', at: dock, r: 3.2, label: () => `Back aboard ${G.ship.name}`, run: async () => {
    ctx.hold(true);
    const ok = await confirm({ title: 'Set sail?', text: `Back aboard ${G.ship.name}. The crew follow you up the plank.`, yes: 'Aboard!', no: 'Not yet' });
    ctx.hold(false);
    if (ok) await ctx.leave();
  } });

  // ---- the save shrine
  const save = land?.save && at(land.save);
  if (save && ISLAND[ctx.id]?.saveZone) I.add({ id: 'ledger', at: save, r: 2.6, h: 2.2, label: 'The Ledger: pin a page', run: () => openSaveBoard(ctx) });

  // ---- the deals board
  const board = at('board');
  if (board && ctx.id === 'port_brindle') I.add({ id: 'board', at: board, r: 2.4, h: 2.4, label: 'Read the notices', run: () => openBoard(ctx) });

  if (ctx.id === 'mercy_rock') mercy(ctx, ticks);
  if (ctx.id === 'port_brindle') brindle(ctx, ticks);
  return (dt) => { for (const t of ticks) t(dt); };
}

// ------------------------------------------------------------------------------------------------ Mercy Rock
function mercy(ctx: LandCtx, _ticks: ((dt: number) => void)[]) {
  const S = ctx.sites, I = ctx.interact;
  const garden = S.get('garden');
  if (garden) I.add({ id: 'turnips', at: garden.pos, r: garden.r + 1.2, label: () => (todayFlag('turnips_today') >= 3 ? 'Turnips (not ripe)' : 'Pull a turnip'), run: async () => {
    const cap = ctx.party.captain; const n = todayFlag('turnips_today');
    const wake = ctx.town.byId('wake');
    if (n >= 3) { cap.play('shrug', { loop: false }); wake?.actor.say('The rest aren\'t ripe, sprout. Neither are you. Ha!', 3.5); audio.sfx('ui_error', { vol: 0.4 }); return; }
    ctx.hold(true);
    cap.face(garden.pos); cap.play('pick_up', { loop: false });
    await new Promise((r) => setTimeout(r, 650));
    audio.sfx('thud', { vol: 0.5 }); audio.sfx('step_grass', { vol: 0.6, delay: 0.1 });
    invAdd('turnip', 1); todayFlag('turnips_today', n + 1);
    toast('+1 Mercy Turnip', 'good');
    const quips = ['Oi! That one had a NAME.', 'Gently! They bruise like tax collectors.', 'Fine. Take the small ones.'];
    if (wake && wake.actor.pos.distanceTo(cap.pos) < 30) wake.actor.say(quips[n % quips.length], 3.6);
    ctx.hold(false);
  } });
  const well = S.get('well');
  if (well) I.add({ id: 'well', at: well.pos, r: 2.2, label: 'Drink from the well', run: async () => {
    const cap = ctx.party.captain; cap.face(well.pos); cap.play('eat', { loop: false });
    audio.sfx('water_lap', { vol: 0.7 }); audio.sfx('drink', { vol: 0.6, delay: 0.4 });
    if (!todayFlag('well_today')) { todayFlag('well_today', 1); for (const m of [G.captain, ...G.crew]) if (!m.dead) m.hp = Math.min(m.maxHp, m.hp + Math.round(m.maxHp * 0.2)); toast('Cold and sweet. Everyone feels a bit better.', 'good'); }
    else toast('Still cold. Still sweet. Still just water.', 'info');
  } });
  const light = S.get('lighthouse');
  if (light) I.add({ id: 'plaque', at: light.pos, r: 4.5, h: 2.6, label: 'Read the plaque', run: async () => {
    ctx.hold(true);
    await say([
      { who: 'narrator', text: 'A brass plaque, green with salt: "MERCY ROCK LIGHT. Lit every night for forty years by A. Greywake, who says he is retired."' },
      { who: 'narrator', text: 'Underneath, scratched with a knife: "I AM RETIRED."' },
    ]);
    ctx.hold(false);
  } });
  const sign = S.get('signpost');
  if (sign) I.add({ id: 'signpost', at: sign.pos, r: 2.2, label: 'Read the signpost', run: async () => {
    ctx.hold(true);
    await say([{ who: 'narrator', text: 'PORT BRINDLE: that way. CLAWHOLD: also that way, but angrier. MOSSJAW: up, apparently. HOME: you are standing in it, sprout.' }]);
    ctx.hold(false);
  } });
}

// ------------------------------------------------------------------------------------------------ Port Brindle
function brindle(ctx: LandCtx, ticks: ((dt: number) => void)[]) {
  const I = ctx.interact;
  // the Brine Boys' toll: Knuckles steps out when you pass the lane after dark
  let cd = 0;
  ticks.push((dt) => {
    cd -= dt; if (cd > 0 || ctx.busy > 0) return; cd = 0.3;
    const k = ctx.town.byId('knuckles'); if (!k || !k.here || isKO('knuckles') || todayFlag('paid_knuckles')) return;
    const cap = ctx.party.captain; if (k.actor.pos.distanceTo(cap.pos) > 4.2) return;
    cd = 25; k.actor.say('Oi. Captain Fancy. C\'mere.', 2.5); audio.sfx('shout', { vol: 0.5 });
    void ctx.talk(k);
  });
  // the training hall (the training mode, when it exists)
  const hall = (ctx.world.island.anchors.shops as Record<string, THREE.Vector3>)?.training;
  if (hall && modes.has('training')) I.add({ id: 'training', at: hall, r: 2.4, label: 'Training hall', run: async () => { await modes.go('training', { from: 'island', island: ctx.id }, { transition: 'paper' }); } });
}
