# src/sea — the 'sail' mode (the Cradle Shoals)

Entry: `src/scenes/sail.mode.ts` → `new SailMode()` (src/sea/sail.ts). Mode id `'sail'`.

```ts
modes.go('sail');                                   // resume at G.location (or Mercy Rock)
modes.go('sail', { at: 'port_brindle' });           // start off an island
// boarding hand-off (director.ts): combat returns here with the result
modes.go('combat', { enc, ret: 'sail', retParams: { board: vesselId, enc } }, { transition: 'ink' });
modes.go('sail', { ...retParams, battle: { outcome: 'win' | 'lose' | 'retreat', encounter, gold, bounty, xp } });
```

## Files
| file | what |
|---|---|
| sail.ts | `SailMode`: build/enter/exit, controls, update order, HUD/audio feeds, persistence (G.location, design hp, chart) |
| world.ts | `SeaWorld`: sky + ocean + weather, every island of data/islands.ts (far model always, near model streamed by distance), clock, weather fronts, Wall of Weather |
| farterrain.ts | far-island ground material (layer average colours instead of 2k texture arrays) |
| vessel.ts | `Vessel`: sailing physics (wind, trim notch, rudder, momentum, tacking/irons, heel/pitch from `ocean.hullPose`, grounding, collisions), damage (rails, sails, fire, hull), sinking, `repair(frac)` |
| ai.ts | `think()` for lane / intercept / hunt / flee / struck / leave / escort / hold / scout |
| cannons.ts | `Gunnery`: broadsides, aim arc preview, ballistic balls, splashes, hits |
| director.ts | encounters (data/sea.ts: Bluecoat patrol + HESPER_STOP, Rook ROOK_INTRO/ROOK_DEFEAT, merchants, pirates), hails, boarding, prizes → `G.fleet`, ports (anchor, pin a page = `save.makePoster`, ashore, shipwright, sell), fleet orders, defeat/rewind |
| deck.ts | `DeckCrew`: the crew working on deck (helm, sheets, guns, bail, kneel when struck), barks |
| camera.ts | `SeaCam`: chase cam, orbit (mouse / RS), wheel zoom, spyglass (RMB) |
| chart.ts | `SeaChart`: parchment chart (M / View), fog of war, markers, route |
| hud.ts / sea.css | physical HUD: compass tape, helm cluster (knots, trim, point of sail), gun plates, prompts, spyglass card |
| wildlife.ts | lanternrays at dusk, gulliaths near cliffs, barnacows in shallows |
| loot.ts | `Flotsam`: floating cargo / debris to scoop |

## Controls
Rudder A/D · LS-x. Sail trim W/S (notches 0..2) · pad D-pad up/down or LS-y flick. Orbit mouse · RS. Zoom wheel.
Spyglass RMB / Z (pad RS click). Fire: hold LMB / RT to aim the broadside on the side you look at, release to fire.
Interact E / pad X (priority: mark the spyglass target > hold to grapple > weigh / drop anchor). Fleet orders: hold F / LT
(radial: follow, attack, hold, scout). Chart M / View. Pause Esc / Start.

## Dev params (`#dev=sail&...`)
`at=<islandId>`, `t=<hour>` (fixed unless `flow=1`), `w=clear|breezy|rain|fog|storm`, `enc=patrol|hesper|rook|merchant|pirate`
(`near=1` alongside, `struck=1` colours struck), `fleet=N`, `map=1`, `spy=1`, `anchor=1`, `aim=port|star`, `fire=port|star`,
`dmg=0..1`, `sail=0..2`, `speed=m/s`, `heading=deg`, `cam=quarter|side|bow|high|low|stern` (+`yaw`,`pitch`,`dist`),
`fresh=1`, `hud=0`, `isl=mercy_rock,wreck` (build only these islands: memory-light headless checks).

## Tuning
All numbers live in `src/data/sea.ts` (`SEA`: wind, gun, lod {ship, island, crew}, wall, patrol/rook/hesper cooldowns, bounty).
