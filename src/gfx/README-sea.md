# GFX-SEA: ocean, sky, weather, VFX, post

The look is STYLIZED (owner correction #5): the sea is our wave sim drawn in clean depth bands (lagoon / turquoise / teal /
blue / open), a painted-sky reflection in four fresnel steps, cel-shaded swell faces and crests, crisp foam shapes with a
pale ring, stepped sun glints and pixel sparkles. The sky is a painted gradient dome with flat sun / moon discs, pixel
stars and painted cumulus billboards (cel bands, lit side to the sun). Sea, dome and clouds carry `userData.noStyle` +
`noInk`; the sea writes alpha 0, the dome INK_OFF. Colours are authored as they should look ON SCREEN and run backwards
through the grade by `paintRadiance()`. VFX are lit volumetric flipbooks.

Units are metres, with +Y up. The sea surface sits at `ocean.level` (0 by default). Wind is in m/s (xz).

## Wiring a scene: order matters

```ts
import { createSky, ENV } from '../gfx/sky';
import { createOcean, islandFromTerrain } from '../gfx/ocean';
import { createWeather } from '../gfx/weather';
import { fx } from '../gfx/fx';

const sky = createSky(scene, { time: 10.5 });           // sun + hemi lights, FogExp2, sky dome, env cube (IBL)
const ocean = createOcean(scene);                        // the sea, with no islands yet
ocean.setIslands(islandModels.map((m) => islandFromTerrain(m.group)));  // shallows, surf, swash on the REAL coastline
const weather = createWeather(scene, { sky, ocean });    // one call drives sky + sea + rain + fog banks + lightning
weather.set('breezy', 0); ocean.snapWeather();

// every frame:
weather.update(dt, camera); sky.update(dt, camera); ocean.update(dt, camera); fx.update(dt, camera);
sky.setFocus(player.position, 40);                       // the crisp-shadow region follows the action
```

`ENV.noReflect.add(obj)` hides an object from the planar mirror and the sky capture. Use it for HUD meshes and big
transparent things.

## Sky: `gfx/sky.ts`

```ts
createSky(scene, o?: SkyOpts): Sky   // SkyOpts { shadows?, fog?, time?, grading?, environment? (scene.environment IBL), cube? (128), clouds? (true) }
sky.setTime(h: number)               // hours 0..24 (wraps); blends 6 painted looks (night/dawn/day/afternoon/golden/dusk)
sky.paint                            // this frame's blended paint (linear): zen hi mid low hor gnd glow c0..c3 (cloud bands)
sky.clouds: Mesh                     // painted cumulus (one instanced draw); coverage = ENV.uCloud, haze = ENV.fogK
paintRadiance(hex, exposure = 1, contrast = 1.04, out?) // linear HDR that the grade shows as `hex` (capped below bloom)
sky.timeSpeed = 0.02                 // hours per real second (0 = frozen)
sky.setFocus(pos, radius = 40)       // centre and half-size (m) of the soft-shadow frustum
sky.update(dt, camera?)              // lights, fog, env cube (re-captured only when the look changes), POSTU, grading
sky.isNight; sky.sunDir; sky.moonDir; sky.look {keyK, skyE, exposure, day, fog}
sky.driveGrading = false             // let your scene own engine.grading()
sky.driveFog = false                 // let your scene own scene.fog
sky.sun: DirectionalLight; sky.hemi; sky.dome; sky.fog; sky.dispose()
SKY_CREDITS: string[]
```

Each look (sky.ts `LOOKS`) has its sun azimuth / elevation, key colour, exposure, grade and a `paint` (sky bands + glow +
four cloud bands, screen hex). Weather paints (storm slate, rain grey-blue, fog pearl) are cross-faded in by the weather
and dimmed with the light. The photo panoramas in `public/sky/*.jpg` are no longer used (SKY_CREDITS is empty).

### Shared state: `ENV` (by reference)

| Field | Meaning |
|---|---|
| `uSunDir` | Direction to the sun |
| `uLightDir` | Key light: the sun by day, the moon by night, never below 3 degrees |
| `uKeyCol`, `uAmbCol` | Linear irradiance |
| `uGlintCol` | Glint colour |
| `uFogCol` | Fog colour |
| `uFogDen` | Fog density |
| `uDay` | 1 = full day, 0 = night |
| `uStorm`, `uRain`, `uCloud` | Weather amounts |
| `uLightning` | Lightning amount |
| `uWind` | Vector2, m/s |
| `uSkyCube`, `skyCube` | Mipmapped cube of the sky |
| `hour` | Current hour |
| `underwater` | Metres the camera is below the surface |
| `gust` | 0..1 |
| `fogK` | Fog amount from fog banks |
| `uUnderCol` | Underwater fog and horizon colour, set by the ocean |
| `ocean: OceanLike \| null` | `heightAt`, `splash?`, `addWake?`, `foam?` |
| `noReflect: Set<Object3D>` | Objects hidden from the mirror and the sky capture |

## Ocean: `gfx/ocean.ts`

The ocean is built from:
- 8 Gerstner waves, identical on CPU and GPU.
- Depth shoaling and surf on island shelves.
- A wind-aligned detail normal map (2 FFT-like tiles).
- Jacobian whitecaps with memory.
- A wake and foam trail map (ping-pong, 512 px over 240 m, following the camera).
- Kelvin wakes.
- Rain rings.
- A planar mirror (half res) and a sky-cube reflection.
- Caustics over a 2k photo sea bed.
- An underwater mode (fog, god-ray dome, surface seen from below).

```ts
createOcean(scene, o?: OceanOpts): Ocean  // { level?, seed?, spokes? (192), far?, wakeSize?, wakeSpan?, reflections?, reflectScale?, pbr? (old PBR shading) }
ocean.update(dt, camera?)                 // after sky.update; also steps floaters
ocean.setIslands(list: Island[])          // { x, z, r, rz?, rot?, shelf?, wobble?, field? }; the 16 nearest the camera are drawn
islandFromTerrain(obj, { level?, match? (/terrain/), margin? (40), shelf? }): Island
                                          // measures the real coastline from the terrain meshes: a 256² signed shore-distance
                                          // field (Island.field: ShoreField), so coves, bays and headlands get the right shallows,
                                          // surf and swash. ~20-60 ms once per island (cache it). Without a field the shore is
                                          // the ellipse { x, z, r, rz, rot } (e.g. gfx/island islandSea), which misses irregular coasts.
ocean.setWeather({ wind?: Vector2, storm?: 0..1, rain?: 0..1 })  // eased (weather.ts calls this for you)
ocean.snapWeather()                       // jump to the target now (scene start)
// queries (CPU, match the GPU surface)
ocean.heightAt(x, z): number;  ocean.normalAt(x, z, out?): Vector3;  ocean.currentAt(x, z, out?): Vector2 (orbital velocity)
ocean.depthAt(x, z): number;   ocean.shoreDist(x, z): { sd, shelf };  ocean.isUnder(p): boolean
ocean.foldAt(x, z): number     // surface compression: 1 flat; the crest breaks below ocean.breakAt
ocean.breakAt; ocean.whitecaps  // the current breaking threshold and whitecap amount 0..1
ocean.buoyancy(points: Vector3[], out?): BuoyancyResult  // heights/depths per point, submerged, surface, normal, force, torque, center
ocean.hullPose(x, z, heading, length, beam, out?): HullPose  // { y, pitch (bow up +), roll (starboard +), normal }
// disturbances
ocean.addWake(pos, dir, width, strength 0..1, length = 2.6*width, mask = true)  // EVERY FRAME per hull: Kelvin V, contact foam,
                                          // glassy churned trail; mask clips the sea inside the waterline plan (no water on deck).
                                          // Pass mask=false for non-hulls (a swimming beast). Max 8 per frame.
ocean.splash(pos, size = 1)               // rings + foam patch (0.3 a bottle .. 4 a cannonball .. 10 a whale)
ocean.foam(p, radius, amount)             // paint foam this frame (~0.02/frame keeps a ring; 1 = a fresh patch)
ocean.float(obj, o?: FloaterOpts): Floater  // { radius, draft, drag, windage, tilt, spin, foam }: bobs, tilts, drifts, foam ring
ocean.unfloat(f) / floater.remove()
// look
ocean.paint(p: SeaPaint)                  // the stylized bands as screen hex at noon: { lagoon, shallow, mid, deep, open, foam } (SEA_PAINT = default)
ocean.palette: SeaPalette                 // linear: lagoon shallow mid deep open (stylized) + sigma scatter sand foam sss (PBR / underwater)
ocean.reflections = false                 // planar mirror off (the sky cube still reflects)
ocean.debug = 1                           // foam debug view (r whitecaps, g wakes/splashes/surf, b final)
ocean.level; ocean.time; ocean.wind; ocean.storm; ocean.rain; ocean.underwater; ocean.floaters; ocean.mesh; ocean.dispose()
```

A ship riding the sea:

```ts
const pose = ocean.hullPose(ship.x, ship.z, heading, L, B, _pose);
ship.position.y = damp(ship.position.y, pose.y, 6, dt);
ship.rotation.set(-pose.pitch, heading, pose.roll, 'YXZ');
ocean.addWake(ship.position, fwd, B, speed / maxSpeed, L);  // every frame, even when slow
```

Helper exports:
- `Swell`: the CPU wave set.
- `bedDepth(sd, shelf)`.
- `shoalK`.
- `WAVE_N`, `ISL_MAX`, `OPEN_DEPTH`.
- `FIELD_N`: up to 16 shore fields are packed 4×4 into one R16F atlas.

## Weather: `gfx/weather.ts`

```ts
createWeather(scene, { sky?, ocean?, kind? }): Weather
weather.set(kind: 'clear'|'breezy'|'rain'|'storm'|'fog', sec = 6)  // ease over sec (0 = instant)
weather.update(dt, camera?)    // BEFORE sky/ocean: writes ENV, ocean.setWeather, POSTU mist, the shared WIND sway
weather.strike(dist?)          // lightning now: bolt + sky flash + engine.flash + delayed audio.sfx('thunder')
weather.now: WeatherState      // eased { wind, storm, rain, cloud, fog, gust, lightning, spray }
weather.kind; weather.windAngle (rad); weather.wind (Vector2 m/s); weather.dispose()
WEATHER_DEFS: Record<WeatherKind, WeatherState>
```

It draws:
- Camera-local rain: soft, motion-blurred streaks, lit by the sky and back-lit by the sun and lightning.
- Raindrop rings and hits on the water.
- Low fog banks.
- Gusts.
- Wind-torn spray off breaking crests (uses `ocean.foldAt` and `breakAt`).

## FX: `gfx/fx.ts` (singleton `fx`)

```ts
fx.play(name: FxName, pos, o?: FxOpts): FxHandle      // one-shot; looping ones run o.duration (2 s)
fx.emitter(name, target: Object3D | Vector3, o?: FxEmitterOpts): FxEmitter  // follows target until .stop(); .rate live
fx.damageNumber(pos, value: number | string, kind?: 'dmg'|'crit'|'heal'|'gold'|'block'|'miss')
fx.fireball(from, to, onHit?, o?: FxOpts & { speed?, arc? }): FxHandle
fx.fireballSplit(from, to, onHit?(p, i), o?: { speed?, arc?, spread?, splitAt?, count? }): FxHandle  // Dumpling's Big Belch: 1 -> 5
fx.sprite(name: SpriteName, pos, o?: SpOpts)          // low level: one flipbook sprite
fx.throwDebris(kind: 'chip'|'plank'|'coin'|'stone', pos, n, { speed?, up?, scale?, dir?, life? })  // 3D PBR, floats on the sea
fx.flashLight(pos, color, intensity, dur, range = 20) // pooled point lights (3)
fx.ground = (x, z) => deckOrTerrainY                  // custom ground; the sea is used where it is higher
fx.attach(scene)    // pin to a scene (default: follows engine.scene)
fx.clear()          // remove everything live (mode change)
fx.update(dt, camera?)  // once a frame after ocean; auto-steps from engine.onUpdate if you forget
fx.stats            // { sprites, debris, emitters, shots }
```

`FxOpts` fields:
- `scale`
- `dir`
- `count`
- `ramp`
- `to`
- `onHit`
- `length`
- `duration`
- `delay`
- `flip`
- `quiet`: no shake or flash.
- `debris`
- `vel`: inherit a ship's velocity.

There are 28 effects (`FX_NAMES`):
- **Water:** splash_small, splash_big, spray, ripple, wake_foam.
- **Guns:** muzzle_flash, muzzle_smoke, cannon_smoke.
- **Fire and smoke:** explosion, fire, embers, smoke.
- **Hits and debris:** sparks, slash_arc, impact, dust, wood_chips, coins, feathers, leaves.
- **Abilities:** heal_motes, rally_ring, water_lance, fireball, flash, shockwave.
- **Misc:** bubbles, rain_hit.

Sounds are the caller's job (`audio.sfx`). Effects on water call `ocean.splash` and `ocean.foam` through `ENV.ocean`.

```ts
fx.play('explosion', p, { scale: 1.5 });
const burn = fx.emitter('fire', mastMesh, { offset: new THREE.Vector3(0, 2, 0) }); burn.stop();
fx.play('cannon_smoke', muzzle, { dir: fwd, vel: shipVel });
fx.fireballSplit(dumpling.mouth, target, (p, i) => hurtAround(p, 2.5));
```

### Sprites: `gfx/fx/sprites.ts` and `gfx/fx/paint.ts`

All sprites go through one instanced draw (4096 max) from one procedurally painted 2048² atlas (`fxAtlas()`, built
about 0.5 s at first import).

Atlas texels:

| Channel | Meaning |
|---|---|
| RG | Normal of the frontmost billow |
| B | Temperature for burning sprites, otherwise albedo variation |
| A | Density |

The shader lights each sprite like the world:
- Wrapped diffuse from the painted normals.
- Self-shadow taps through the density toward the sun.
- Back-lit silver lining (HG phase).
- Sky fill.
- Black-body emission in HDR, which blooms.
- Fog.
- Premultiplied alpha.

Flipbook frames cross-fade, except snap sprites such as glints and leaves.

`SpOpts` fields:
- `scale`, `rot`, `ramp`, `emit`
- `mode`: 0 billboard, 1 flat, 2 velocity-stretched.
- `vx`, `vy`, `vz`, `grav`, `drag`, `spin`, `delay`
- `loop` (s), `speed`, `flip`
- `land`: 1 vanish, 2 vanish + splash.
- `ride`, `fade`, `alpha`, `grow`, `wobble`, `phase`

Sprite names (`SpriteName`): dust, impact, spark, slash, splash, column, smoke, poof, shock, ring, glint, ripple, drop,
rainhit, foam, blast, flame, orb, muzzle, star, leaf, feather, plus, bubble, ember, dot, chip.

Ramps (`FX_RAMPS`, natural albedo dark/light plus emission cool/hot): water, foam, fire, flash, smoke, soot, steam, sand,
wood, gold, spark, heal, holy, steel, leaf, feather, bubble, arcane, ink (squid ink in water).

Debug helper: `fxAtlasCanvas(ramp, hot)`.

## Post: `gfx/postfx.ts` (engine post chain, `core/engine.ts`)

The chain is RenderPass, then `AtmoPass`, then UnrealBloom, then `GradeShader`.
- `AtmoPass` does half-res SSAO, quarter-res sun shafts and height mist with HG sun glow.
- `GradeShader` does exposure, ACES, the grade, lens dirt, vignette, fringe, grain, flash and letterbox.

`POSTU` holds the shared uniforms. The sky and weather drive them every frame. Override them after `sky.update` if a
scene needs to.

| Uniform | Meaning |
|---|---|
| `uAO` | SSAO strength |
| `uAORadius` | SSAO radius |
| `uShafts` | Sun shaft strength |
| `uMistDen` | Mist density |
| `uMistH` | Mist scale height |
| `uMist` | Mist amount |
| `uMistCol` | Mist colour |
| `uSunCol` | Sun colour |
| `uSunDir` | Sun direction |
| `uSeaLevel` | Sea level |

The sea writes alpha 0, so water gets no AO.

## Dev lab: `#dev=sealab` (`scenes/dev/sealab.mode.ts`)

The lab shows Mercy Rock, two far islets, *The Soggy Biscuit* (gfx/ship) riding the swell with a wake, floating barrels
and crates, plus the sky, weather and fx.

URL parameters:

| Param | Values |
|---|---|
| `t` | Hour |
| `w` | clear, breezy, rain, storm, fog |
| `cam` | sail, wake, close, low, high, island, shore, under, fx |
| `hull` | 0 = stationary |
| `refl` | 0 = mirror off |
| `hud` | 0 = HUD off |
| `flow` | 1 = time flows |
| `fx` | Effect name, spawned at the screen centre |
| `dbg` | 1 = foam debug view |

| Action | Keyboard and mouse | Controller |
|---|---|---|
| Spawn fx | 1–9 (Shift for the second bank) | A walks through every effect |
| Time of day | `[` `]` | LB / RB |
| Weather | W | Y |
| Hull sails / stops | H | B |
| Camera preset | C | X |
| Time flows | T | View |
| Reflections | R | – |
| Fireball split | F | – |
| Damage numbers | N | – |
| Drop the floaters | B | – |
| Orbit | Drag | RS |
| Zoom | Wheel | – |

Dev hooks: `window.__sealab` (`spawnFx(name)`, `screenCenter()`, `ocean`, `sky`, `weather`), `__engine` and `__fx`.

## Known limits

- There is no screen-space refraction of submerged objects. Refraction is a depth tint only.
- Reflection is a planar mirror, not SSR.
- There are no soft particles and no per-sprite depth sort.
- The hull water mask is a 2D waterline plan, so it ignores pitch and roll.
- Shore fields come from terrain only. Rocks and props standing in the water get no shallows.
- The sea bed depth comes from the shore distance, not from the terrain's real underwater slope.
