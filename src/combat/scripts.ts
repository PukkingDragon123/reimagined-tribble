// Scripted encounters (director scripts), keyed by encounter id. Battle runs SCRIPTS[def.id] unless opts.script is
// given (or null). A script returns the outcome (or calls d.end itself).
import * as THREE from 'three';
import { input, type Action, type Glyph } from '../core/input';
import type { Director } from './director';
import type { Battle } from './battle';
import type { Outcome, Unit } from './sim/types';

export type BattleScript = (d: Director, b: Battle) => Promise<Outcome | void>;

const moveGlyphs = (): (Action | Glyph)[] => (input.device === 'pad' ? [{ kind: 'pad', label: 'LS', style: input.padStyle }] : ['up', 'left', 'down', 'right']);
const flat = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/** Mercy Rock, sunset: Grandpa Wake teaches the basics. One honest hit wins the boat. */
async function prologueWake(d: Director, b: Battle): Promise<Outcome> {
  const sim = b.sim; const cap = sim.captain; const wake = d.who('wake');
  if (!cap || !wake) return 'win';
  cap.minHp = 1; wake.minHp = 1;
  d.control(wake, 'script'); d.energy(0, 0);
  // squared up a few paces apart (spawn spots are random): the intro two-shot and the first 'walk up' beat need it
  { const p = wake.pos.clone(); p.z -= 5.2; p.x += 0.6; if (!d.place(cap, p)) { p.x -= 1.2; d.place(cap, p); } }
  // ---- intro
  d.cinematic(true); d.frame([cap, wake], { t: 0.01, dist: 8, height: 1.6 }); await d.wait(0.8);
  d.face(wake, cap); d.face(cap, wake);
  await d.say([
    { who: 'wake', text: 'Right then, sprout. One honest hit before the sun touches the water, and the boat is yours.', mood: 'smile' },
    { who: 'cap', text: 'Just one?' },
    { who: 'wake', text: 'Just one. Miss, and you scrub pickled-egg jars till you\'re older than me. Hup!', mood: 'grin', anim: 'laugh' },
  ]);
  d.freeCam(); d.cinematic(false);

  // ---- 1. move
  const start = cap.pos.clone();
  d.prompt('Walk up to Grandpa', moveGlyphs());
  await d.until(() => flat(cap.pos, start) > 2.2 || flat(cap.pos, wake.pos) < 3, 14);

  // ---- 2. attack (he blocks everything, of course)
  d.prompt('Attack', ['attack']);
  let tries = 0; const offA = d.on('hit', (e) => { if (e.dst === wake && e.src === cap) tries++; });
  const offB = d.on('dodged', (e) => { if (e.u === wake) tries++; });
  await d.until(() => { if (wake.state === 'free' || wake.state === 'block') { d.face(wake, cap); wake.intent.block = true; } return tries >= 3; }, 20);
  offA(); offB(); wake.intent.block = false;
  d.bark(wake, 'Heh. Too slow, sprout!');
  await d.wait(0.6);

  // ---- 3. dodge the shove
  d.prompt('Roll out of the red', ['dodge']);
  for (let i = 0; i < 3; i++) {
    await d.moveTo(wake, cap.pos.clone().lerp(wake.pos, 0.55), 3); wake.intent.point = null;
    d.face(wake, cap); d.cast(wake, 'wake_shove', cap);
    if (i === 0) d.slowmo(0.35, 0.7);
    const r = await Promise.race([d.once('dodged', (e) => e.u === cap, 2.5), d.once('hit', (e) => e.dst === cap && e.src === wake, 2.5).then(() => null)]);
    if (r) { d.bark(wake, 'Oho! Nimble!'); break; }
    d.bark(wake, i < 2 ? 'Again! Before it lands!' : 'Close enough.');
    await d.until(() => cap.state === 'free', 3); await d.wait(0.5);
  }
  await d.wait(0.8);

  // ---- 4. block the flurry
  d.prompt('Hold to block his flurry', ['block']);
  for (let i = 0; i < 3; i++) {
    await d.moveTo(wake, cap.pos.clone().lerp(wake.pos, 0.35), 3); wake.intent.point = null;
    d.face(wake, cap); d.cast(wake, 'wake_flurry', cap);
    const r = await d.once('hit', (e) => e.dst === cap && e.blocked, 2.6);
    if (r) { d.bark(wake, 'Good guard!'); break; }
    d.bark(wake, 'Shoulders up! Again.'); await d.until(() => cap.state === 'free', 3); await d.wait(0.6);
  }
  await d.wait(0.8);

  // ---- 5. a card
  const card = b.cards.hand[0];
  if (card) {
    d.energy(cap.maxEnergy, 1);
    d.prompt('Play a card', ['card1']);
    await d.until(() => b.cards.cooldown(card) > 0 || cap.energy < cap.maxEnergy - 1, 20);
    d.bark(wake, 'Now THAT is a trick!');
  }

  // ---- 6. the honest hit: he fights back now (he cannot fall, nor can you)
  d.prompt('Land one honest hit', ['attack']);
  d.release(wake); wake.status.guard = 0;
  const got = await d.once('hit', (e) => e.dst === wake && !e.blocked && !!e.src && e.src.team === 0, 150);
  d.prompt(null);
  if (!got) { await d.say([{ who: 'wake', text: 'The sun\'s down, sprout. Dishes. Forever.', mood: 'smile' }]); return 'lose'; }
  d.slowmo(0.2, 1.6); d.flash(0xffe6b0, 0.35); d.shake(0.4, 4);
  d.control(wake, 'script'); d.player(false); await d.wait(1.4);
  d.cinematic(true); d.frame([cap, wake] as Unit[], { t: 1.2, dist: 6.5, height: 1.4 }); d.anim(wake, 'laugh');
  await d.say([
    { who: 'wake', text: 'HA! There it is! Right on the whiskers!', mood: 'happy' },
    { who: 'wake', text: 'The Soggy Biscuit is yours, Captain. Try not to sink her before lunch.', mood: 'smile' },
  ]);
  d.cinematic(false);
  return 'win';
}

export const SCRIPTS: Record<string, BattleScript> = {
  prologue_wake: prologueWake,
};
