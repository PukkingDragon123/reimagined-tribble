// Street fights on the spot: trouble in town (a toll, an insult, an arrest) turns into a real-time crew battle on the
// same ground. The battle (combat/Battle, island arena at the spot, same island layout, same hour and weather, the land
// camera's yaw / pitch / zoom) is staged under an ink wipe, driven by the island mode, then the town comes back:
// winners stay where they stood, losers wake up somewhere embarrassing with a lighter purse.
import * as THREE from 'three';
import { G, addGold, toast } from '../core/state';
import { audio } from '../core/audio';
import { transition } from '../ui';
import { Battle, type BattleResult } from '../combat';
import type { EncounterDef, FoeSpec } from '../data/encounters';
import { FOES } from '../data/encounters';
import { FOE_GANGS, NPCS } from '../data/town';
import { knockOut, beatTarget, advanceHours, haggleState, saveLand } from './state';
import type { LandCtx, FightOutcome } from './ctx';
import type { NpcActor } from './npcs';

export interface FightHooks {
  /** the island mode drives this battle each frame (null = back to the town) */
  setBattle(b: Battle | null): void;
  /** re-assert the town's view, sky, fx ground, labels, music after the battle is disposed */
  restore(): void;
}
const _c = new THREE.Vector3();

export async function streetFight(ctx: LandCtx, hooks: FightHooks, leader: string, o: { npc?: NpcActor; banner?: string } = {}): Promise<FightOutcome | null> {
  const gang = FOE_GANGS[leader] ?? [{ foe: leader }];
  if (!gang.every((g) => FOES[g.foe])) { console.warn('[land] unknown foe in gang', leader); return null; }
  ctx.hold(true); ctx.hud.show(false); ctx.interact.hide();
  const cap = ctx.party.captain;
  // the brawl happens between the captain and whoever started it
  if (o.npc) _c.lerpVectors(cap.pos, o.npc.actor.pos, 0.5); else _c.set(cap.pos.x + Math.sin(cap.facing) * 3, 0, cap.pos.z + Math.cos(cap.facing) * 3);
  const spot = ctx.world.freeSpot(_c.x, _c.z, 1.2, 6);
  const sp = ctx.world.island.anchors.spawn;
  const lead = FOES[leader];
  const def: EncounterDef = {
    id: 'street_' + leader, name: o.banner ?? (lead ? `${lead.name}${lead.title ? ', ' + lead.title : ''}` : 'Street Fight'), blurb: 'Trouble in town.',
    arena: { kind: 'island', island: ctx.id, anchor: 'spawn', radius: 9.5, offset: [spot.x - sp.x, spot.z - sp.z] },
    allies: 'party', foes: gang.map((g): FoeSpec => ({ foe: g.foe, n: g.n, side: 'enemy' })),
    music: 'battle', ambience: ['crowd'], weather: (G.weather === 'breezy' ? 'clear' : G.weather) as EncounterDef['weather'], time: G.hour,
    canRetreat: true, win: 'eliminate', lose: 'captain', rewards: { gold: 0, bounty: 0, xp: 12 }, crowd: true,
  };
  audio.sfx('shout', { vol: 0.8 }); audio.sfx('crowd_ooh', { vol: 0.6, delay: 0.3 });
  await transition('cover', 'ink');
  let b: Battle | null = null; let resolve!: (r: BattleResult) => void; const ended = new Promise<BattleResult>((r) => (resolve = r));
  try {
    b = new Battle(def, { drive: false, onEnd: (r) => resolve(r) });
    b.cam.yaw = ctx.cam.yaw; b.cam.pitch = ctx.cam.pitch; b.cam.dist = Math.min(18, ctx.cam.dist);
    await b.start();
    hooks.setBattle(b);
  } catch (e) {
    console.error('[land] street fight', e);
    b?.dispose(); hooks.setBattle(null); hooks.restore();
    await transition('reveal', 'ink'); ctx.hud.show(true); ctx.hold(false);
    return null;
  }
  await transition('reveal', 'ink');
  const r = await ended;
  await transition('cover', 'ink');
  const end = b.sim.captain ? new THREE.Vector3(b.sim.captain.pos.x, 0, b.sim.captain.pos.z) : null;
  hooks.setBattle(null); b.dispose(); hooks.restore();
  const outcome = r.outcome as FightOutcome;
  const npcDef = o.npc?.def ?? Object.values(NPCS).find((n) => n.foe === leader) ?? null;
  if (outcome === 'win') {
    beatTarget(leader);
    if (npcDef && npcDef.role !== 'keeper') { knockOut(npcDef.id); const n = ctx.town.byId(npcDef.id); if (n) { n.mode = 'off'; n.actor.setVisible(false); } }
    if (leader === 'brask_smith') { const hs = haggleState('weapons'); hs.amount = Math.max(hs.amount, 0.2); hs.done = true; toast('Brask respects a good swing: 20% off arms today.', 'good'); }
    if (leader === 'brindle_bluecoat') G.relations.admiralty = Math.max(-100, (G.relations.admiralty ?? 0) - 10);
    else G.relations.brindle = Math.min(100, (G.relations.brindle ?? 0) + 2);
    if (end && ctx.world.walkable(end.x, end.z)) ctx.party.teleport(ctx.world.freeSpot(end.x, end.z, 0.5, 4), cap.facing);
  } else if (outcome === 'lose') {
    const lost = Math.round(G.gold * 0.25); if (lost) addGold(-lost);
    advanceHours(2);
    const s = ctx.sites.get('tavern') ?? ctx.sites.get('dock')!;
    ctx.party.teleport(ctx.world.freeSpot(s.pos.x, s.pos.z, 0.5, 8), s.face);
    for (const m of [G.captain, ...G.crew]) if (!m.dead) m.hp = Math.max(m.hp, Math.round(m.maxHp * 0.3));
    toast(`You wake up ${ctx.sites.has('tavern') ? 'behind the Laughing Rib' : 'on the pier'}. Your purse is ${lost} G lighter.`, 'bad');
  } else {
    const d = ctx.sites.get('dock'); if (d) { _c.copy(cap.pos).lerp(d.pos, 0.35); ctx.party.teleport(ctx.world.freeSpot(_c.x, _c.z, 0.5, 6), cap.facing); }
    toast('You leg it. Dignity: misplaced.', 'info');
  }
  saveLand();
  await transition('reveal', 'ink');
  ctx.hud.show(true); ctx.hold(false);
  return outcome;
}
