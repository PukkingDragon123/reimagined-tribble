# src/combat — real-time crew battles

## CardHandHost (stable: the CARDS agent builds the 3D hand on this)

```ts
import type { CardHandHost, CardTarget, Unit } from '../combat';
// battle.cards is the host (Battle from startBattle(); also window.__combat.battle.cards in the dev lab)
interface CardHandHost {
  readonly energy: number;              // the captain's energy (every card costs it, whoever performs it)
  readonly maxEnergy: number;
  readonly hand: string[];              // card (= SkillDef) ids in slot order: captain skills, then crew / companion signatures
  cooldown(id: string): number;         // seconds left (0 = ready)
  cooldownMax(id: string): number;      // full cooldown of that card (sweep fraction = cooldown / cooldownMax)
  cost(id: string): number;             // energy cost
  canPlay(id: string): boolean;         // in hand, affordable, off cooldown, its unit able to act
  why(id: string): '' | 'energy' | 'cooldown' | 'unit' | 'locked';   // why not
  play(id: string, target?: CardTarget): boolean;   // false if it could not be played
  unitFor(id: string): Unit | null;     // who performs it (captain, a crewmate, Dumpling)
  aim(id: string): CardTarget | null;   // what play() would target right now (preview / highlight)
  onChange(fn: () => void): () => void; // energy / cooldown / hand changed (throttled to ~10 Hz); returns unsubscribe
}
type CardTarget = Unit | THREE.Vector3 | null;   // unit for 'enemy'/'ally' cards, ground point for 'area'/'line'/'cone'
```

- `play(id)` with no target aims for you: the captain's current target, else the enemy / point under the cursor, else the
  nearest sensible target (area cards: the densest enemy cluster in range).
- Data: `SKILLS[id]` (src/data/skills.ts) has name, energy, cooldown, target, range, radius, desc, flavor, anim, vfx.
- `Unit` fields a card face may use: `id, name, kind ('captain'|'crew'|'companion'|...), crewId, look (CharLook) |
  creature (id), hp, maxHp, energy, alive`. Portraits: `portrait(unit.look)` (src/chars/portrait.ts).
- Until the 3D hand exists, 1-4 / D-pad play `hand[0..3]` directly and the combat HUD draws simple slots
  (`battle.hud.showCards = false` hides them once the CARDS hand is up).

### Mounting the 3D hand (CARDS agent)
`Battle.start()` lazily imports `src/cards/index.ts` (if it exists) and calls the first export found of
`createHand | cardHand | hand` as `make(host: CardHandHost, { camera: THREE.PerspectiveCamera })`. It must return
`{ update(realDt: number): void; dispose(): void; blocksPointer: boolean }`. The battle then hides its fallback slots,
ticks `update` every frame, routes `blocksPointer` into world-click gating (true while the mouse is over / dragging a card)
and calls `dispose()` when the battle ends. The hand reads its own keys (1-4, D-pad, RT focus).

## Starting a battle

```ts
import { startBattle, type BattleResult } from '../combat';
const b = await startBattle('boarding_pirates', { onEnd: (r: BattleResult) => modes.go('sail', { battle: r }) });
// or as a Mode:  modes.go('combat', { enc: 'marine_patrol', ret: 'sail', retParams: { ... } })
```

`startBattle(def: string | EncounterDef, o?: BattleOpts): Promise<Battle>` builds stage + sim + bodies + HUD, waits for
models (max 9 s), hooks `engine.onUpdate` (unless `drive: false`) and runs the encounter's director script.

`BattleOpts` (all optional): `onEnd(r)` · `party` (default from `G`: captain, crew, companions) · `seed` · `autoplay`
(captain on AI) · `designs { ally, enemy, ship }` (ShipDesign; default `'player'` = `G.ship`) · `drive` (default true;
false = owner calls `battle.update(dt, realDt)`) · `view` (engine.view on start, default true) · `hud` · `music` ·
`script: BattleScript | null` (default `SCRIPTS[def.id]`; null = none) · `banner` (victory/defeat board, default true) ·
`applyRewards` (gold/bounty/xp/crew HP into `G`, default true).

`BattleResult`: `{ outcome: 'win'|'lose'|'retreat', encounter, gold, bounty, xp, time, ko: string[], lost: string[],
hp: Record<crewId, number>, kills }`. On a win the haul is already added to `G` (unless `applyRewards: false`).
Defeat: the `combat` mode goes to `'rewind'` (ink transition) when that mode exists, else to `ret`.

`Battle`: `def · sim (Sim) · stage · cam (BattleCamera) · presenter · player (PlayerControl) · hud (BattleHud) ·
director (Director) · cards (CardHand = CardHandHost) · hand (mounted 3D hand or null) · outcome · result · scene · camera ·
update(dt, realDt) · retreat() · showHand(on) · cardsBusy · pausePoll() · dispose()`.
A mode that drives a battle itself (`drive: false`) calls `if (battle.pausePoll()) return; battle.update(dt, realDt)`:
`pausePoll()` is `pauseMenu.poll()` except while the card hand is targeting (then Esc / pad B belong to the hand).

Bus events (`bus` from core/state): `battle:start` (battle) · `battle:end` (result: BattleResult) · `battle:death` (unit) ·
`battle:ko` (unit) · `battle:wave` (index: number) · `battle:card` (id, unit).

## Encounters (src/data/encounters.ts)
`ENCOUNTERS[id]: EncounterDef` = `{ id, name, blurb, arena, allies?: 'party'|'captain', foes: FoeSpec[], waves?, props?,
music?, ambience?, weather?: 'clear'|'breezy'|'rain'|'storm'|'fog', time?, canRetreat?, win?: 'eliminate'|'boss'|
'survive:<s>'|'script', lose?: 'captain'|'party'|'never', rewards: { gold, bounty, xp, items? }, scripted?, crowd? }`.
Arenas: `{ kind: 'deck', ship }` · `{ kind: 'ships', ally, enemy, gap, planks, ropes }` (boarding) ·
`{ kind: 'island', island, anchor, radius }` · `{ kind: 'ring', radius, crowd }`.
`FoeSpec = { foe, n?, side?: 'ally'|'enemy'|'center', at?: [x, z], level?, name? }`; foes in `FOES`, specials in `FOE_SKILLS`.
Ids: prologue_wake, boarding_pirates, marine_patrol, island_wildlife, arena_round1, arena_round2, rook_boss, hesper_duel.

## Director (battle.director): cutscenes + tutorials
Everything awaitable; `until/wait` count real seconds (they run while the sim is paused).
```ts
const d = battle.director, wake = d.who('wake')!;
d.cinematic(true); d.frame([battle.sim.captain!, wake], { dist: 7 });
await d.say([{ who: 'wake', text: 'One honest hit, sprout.', mood: 'smile', anim: 'laugh' }]);
d.cinematic(false); d.freeCam();
d.prompt('Roll out of the red', ['dodge']); d.cast(wake, 'wake_shove', battle.sim.captain);
await d.once('dodged', (e) => e.u === battle.sim.captain, 3); d.prompt(null);
```
- time: `until(pred, timeout?) → Promise<boolean>` · `wait(s)` · `waitGame(s)` (battle seconds)
- events: `on(type | '*', fn) → off` · `once(type, match?, timeout?) → Promise<event | null>`
- stage: `pause(on)` · `player(on)` · `hud(on)` · `cinematic(on)` (letterbox, no HUD, no control) · `slowmo(k, s)` ·
  `shake(a, decay)` · `flash(color, alpha)`
- camera: `shot(pos, look, { fov, t })` · `frame(units, { dist, height, yaw, t, fov, lift })` · `freeCam()`
  (`frame` without `yaw`: a two-unit frame goes side-on, on the side that does not look into the sun)
- talk: `say(lines, { pause = true })` (ui dialogue; `line.anim` / `line.mood` play on the speaker) · `who(id)` (`cap`,
  crew id, foe id, `wake`, `dumpling`) · `prompt(text | null, actions)` (live KB/pad glyphs) · `bark(u, text)` · `callout(text)`
- puppetry: `control(u, 'script'|'ai'|'player')` · `release(u)` · `moveTo(u, p, timeout)` · `attack(u, t)` · `face(u, t)` ·
  `anim(u, name, { speed, loop })` · `cast(u, skillOrFoeSkillId, target?, point?)` · `order(u, kind, target?, point?)` ·
  `spawn(FoeSpec[])` · `energy(fill?, rate?)` · `end(outcome)`
- scripts: `SCRIPTS[encounterId] = async (d, b) => 'win' | 'lose' | void` (src/combat/scripts.ts; `prologue_wake` = the
  Grandpa Wake tutorial: move, attack, dodge, block, card, one honest hit).

## Player controls in battle (src/combat/view/player.ts)
KBM: WASD move (camera relative) · LMB foe = attack-move / ally = select / ground = move (near a foe or moving = swing at
cursor) · RMB order selected crew (or all): foe = attack, ally = protect, ground = move · Space dodge (i-frames; perfect
dodge = slow-mo) · Shift block (stamina; perfect block = parry; empty = guard break) · E interact (pick up / throw / rope
/ climb; cycles crew when nothing is near) · Q/E cycle crew · Tab all crew · F hold wheel (7 orders + Big Belch) ·
C companion Big Belch · R hold 1.6 s retreat · Z tactical (overhead + slow-mo) · wheel zoom · 1-4 cards · Esc pause.
Pad: LS move · RS cursor (drifts to the nearest foe ahead when idle) · A attack (attack-move on the cursor's foe) ·
B dodge · LB block · X interact/throw · Y companion · RB cycle crew · LT wheel · View hold retreat · D-pad cards.

## Modes
- `combat` (src/scenes/combat.mode.ts): params `{ enc, seed?, ret?, retParams?, autoplay? }`; on end goes to `ret`
  (default `'sail'`, else menu) with `{ ...retParams, battle: BattleResult }`; defeat goes to `'rewind'` if registered.
- `combatlab` (src/scenes/dev/combatlab.mode.ts): `#dev=combatlab&enc=<id>&seed=&auto=1&hud=0&zoom=&yaw=&freeze=<s>&slow=<k>&loop=0&script=0&ff=<k>&warp=<s>`
  (`ff` = sim fast-forward x k, `warp` = run the whole battle s seconds ahead on load: headless SwiftShader renders ~1-3 fps).
  Keys N/B next/prev encounter, K kill foes, H HUD, T captain autopilot. `window.__combat = { battle, sim, cards, director,
  presenter, restart(enc?), next(d) }`.

## Internals (for maintainers)
- `sim/` is pure (THREE math only, runs in node): `Sim` fixed 60 Hz (`step(dt)` accumulates, max 6 substeps), units,
  AI (roles, targets, morale, barks), skills (crew cards + foe specials with telegraphs), physics chaos (knockback,
  launch/ragdoll, overboard + swim + climb, breakables, fire spread + rain/water, kegs, throwables, ropes, planks).
  Emits `SimEvent`s; `Battle.update` forwards them to `director.dispatch`, the bus, then `presenter.drain()`.
- `view/`: `stage` (sea/ships/island/ring + sim to bobbing-deck transform; `fade.ts` dissolves each ship's rig above head
  height with an ordered dither on cloned materials so the deck stays readable from the high camera; a warm fill light
  follows the camera focus and fades in as the key light weakens: dusk, night, storm), `bodies` (chars rigs / creatures, ragdoll),
  `presenter` (events to anims, VFX, SFX, hitstop, numbers, barks), `decals` (telegraphs, markers), `camera`, `player`, `hud`.
- World markers (style correction #5: no DOM boxes or circles with text in the arena):
  - `decals.ts`: every ground decal is pixel art (12 art px per metre, hard edges, coloured ink outline): red telegraphs,
    gold ally previews, dotted aim beams, a red chalk X under the captain's target, dashed chalk circles (hover, pad
    cursor, the captain's move click), a blue chalk ring for orders on a unit.
  - `marks.ts`: `RopeRing` (selected crew: gold rope on four stakes, pops in), `FlagPin` (crew ground orders: pennant
    drops in, wobbles, flutters), `PixelBars` (over-head HP bars, one instanced draw, pixel-exact, ghost drain, gold
    outline when hovered / targeted), `PixelTags` (barks, skill call-outs over the caster, the hovered foe's name: pixel
    font drawn once into a canvas, pinned to the head at an integer art-pixel scale).
  - `presenter.say(u, text, 'bark' | 'card' | 'foe')`, `presenter.anchor(u, up)`, `presenter.tags`, `presenter.bars`.
  - Screen-space billboards and decals carry `userData.noStyle / noInk` (gfx/style.ts opt-out); rope ring and flag pin
    are world objects and take the stylizer.
- Hitstop: engine dt is 0 during hitstop, so sim, bodies and FX freeze; the camera runs on real dt.
- Headless test: `node src/combat/test/run.mjs` (bundles sim.test.ts with rolldown; runs every encounter on autoplay, a
  31-unit stress tick, and asserts battles resolve and AI never stalls).

## Known gaps
- Rope swings and planks are sim-complete; visuals are simple rope lines / plank meshes from gfx props.
- No per-encounter director scripts beyond `prologue_wake`; boss intros use the HUD boss bar + callouts.
- Card hand: the 3D hand from `src/cards` (`createHand`) is mounted when it loads; the HUD card slots are only a fallback.

