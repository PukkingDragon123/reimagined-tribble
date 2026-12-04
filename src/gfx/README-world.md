# GFX-WORLD: models, props, islands, ships

Realistic lit PBR everywhere (MeshStandardMaterial, full map set, linear + mips + aniso 8). No toon, no ink
(`addInk`/`WORLD.ink` are no-ops). Units: metres, +Y up; ships face +Z (bow), island-local coords centred on the island.

## Models (`gfx/models.ts`): decimated Poly Haven GLBs
```ts
model(name: ModelName, o?: { scale?: number; h?: number; shadows?: boolean; tint?: ColorRepresentation }): THREE.Group  // clone, pivot = bottom centre
instanceModel(name, mats: THREE.Matrix4[], o?: { shadows?: boolean; tints?: (ColorRepresentation | null)[] }): THREE.Group // one InstancedMesh per material
preloadModels(names?: ModelName[]): Promise<void>;  loadModel(name): Promise<ModelTemplate>;  whenModel(name, cb)
modelSize(name, scale = 1): THREE.Vector3;  MODELS[name] = { h, size, tris, metal, rough, file?, node? };  MODEL_NAMES;  isModel(n)
```
`model()` is usable before the GLB arrives (fills in on load). 123 models: barrel, chest, cannon, crate, crate_small, lantern,
lantern_wood, bucket(_b), basket(_b), stool(_b), table(_round), bench, ladder, lifebuoy, fire_pit, pot(_enamel), bottles, conch, oil_lamp,
spade, brass_pot, compass, goblets, candlestick, books, vase, bowl, apple, tea_set, magnifier, pocket_watch, candleholders, planter,
bananas, anchor, rock_red, sand_rocks, cliff_a/b, coast_rocks(_b/_c), land_rocks_b/c, rock_a..rock_f (one shared GLB, `node`), driftwood(_b),
stump, roots, statue, statue_shark, statue_whale, bust; plants (each with a `<name>_far` LOD): bush_a..d, shrub_a..d, shrub_low, fern_a..d,
tree_wide, tree_tall, anthurium_a..f, calathea_a..e, pachira_a..d. Budgets: small 800-3k tris (1k maps), large 4-8k (cliffs 2k maps).
Plants (`isPlant(name)`) get the foliage material: alpha-tested leaf cards, two-sided, wind sway, leaf translucency, swaying cut-out shadows.

Add / rebuild a model:
```sh
cd tools/world && npm i                       # once
node phlod.mjs barrel cannon                   # art/world/models.json entry -> public/models/world/<name>.glb + art/world/meta.json
python3 tools/world/models-table.py           # regenerate the MODELS table in gfx/models.ts (from meta.json)
```
models.json fields: `id` (Poly Haven), `name`, `tris` budget, `atlas` (max map px), `nodes`/`skip`, `split` {name: nodeRegex} for multi-model
sets, `weights`, `srcFile` (`lerfolese:<path>` = a GLB from the owner's Lerfolese clone, `$LERFOLESE`), `alpha` (merge the PH Alpha map into an
RGBA leaf texture), `leaves` {share, maxScale, simplify, err, thin: {matRegex: keep | [keep, grow]}} (card decimation: simplify cards,
thin whole cards and grow the survivors, solid parts get the rest of the budget), `lods` [{suffix, tris, atlas, leaves}] (extra LOD files).
Sources are cached in `$PH_CACHE`. Credit new sources in CREDITS.md.

## Props (`gfx/props.ts`)
```ts
prop(name: PropName | string, o?: PropOpts): THREE.Group   // userData = PropInfo { colliders, walk, lights, fx, points, breakable, hp, explosive, size, h, models }
scatter(name, pts: ScatterPoint[], o?: PropOpts & { shadows?: boolean; variants?: number }): THREE.Group  // instanced (grass, rocks, shells...)
PROP_NAMES; DYNAMIC_PROPS; isDynamicProp(name, o); buildProp(name, o, ks?) -> { ks: KitSet, info }
```
PropOpts: `seed, v (variant), color, trim, scale, w/d/h/len, lit, text/sign/flag/service, far`, plus builder-specific keys.
GLB-backed props (`props/glb.ts`): barrel, powder_keg, crate (v%2 small/large), chest, bucket, stool, table, bench, cannon, anchor, campfire,
rock (6 mossy variants, `tint` grey|dark|sand|moss|red), outcrop, pebbles, reef (no collider), sea_stack (`h`), cliff (`h`), driftwood, log,
stump, cannonball_pile; every other MODELS name is also a plain prop (`prop('compass')`). Kit-built props
(docks, huts, lighthouse, ribs, fort walls, ruins) use the shared PBR atlas (`tex.ts atlas()`, albedo 4096 + normal / ARM 2048: Poly Haven
photo tiles, the hero sets `deck wood woodDark beam hull paintWhite paintBlue plaster roof` at 704 px per repeat from 1k sources in
`public/models/tex1k`, the rest 416 px from 512; plus painted tiles for signs, flags, windows, cards).
`putModel(ks, info, name, x, y, z, ry, s | [sx, sy, sz], tint?, tilt?)` places a GLB inside a custom builder (non-uniform scale allowed).

Flora (`props/flora.ts`, `props/foliage.ts`): `floraGroup(placements, { shadows })` instances everything in 32 m cells of THREE.LOD (near
instanced / `_far` instanced / culled). Kinds: `FLORA_KINDS` = palm_0..3 (code-built palms: PH palm bark trunk, photo frond cards), grass_0..1
(instanced alpha-card tufts, wind + distance shrink) + `PLANT_KINDS` (the GLB plants above). Prop builders: `palm`, `tree` (tree_tall/wide),
`bush` (a tropical clump: pachira or bush core + anthurium / calathea / fern ring), `fern`, `flowers`, `grass`.
`foliage(mat, { h, sway, trans, keepSide })` patches any MeshStandardMaterial with the shared wind / translucency; `foliageDepth(map, alphaTest, h)`
is the matching swaying shadow material.

## Islands (`gfx/island.ts`)
```ts
buildIsland(def: IslandDef | string, o?: { detail?: 'near' | 'far'; lights?: number }): IslandModel
islandSea(def): IslandSea   // world-space shoreline ellipse { x, z, r, rz, rot, shelf } for ocean.setIslands (cached)
```
IslandModel: `group` (add to scene, place at def.x/def.z), `dynamic` (movable props), `heightAt/groundAt/surfaceAt(x,z,y)/walkable`,
`colliders`, `walks`, `anchors` (spawn, dock, moor, shrine, shack, grandpa, clearing, ...), `navGrid`, `lights`, `fx`, `update(dt, night, focus)`, `dispose()`.
Terrain: 5 height-blended Poly Haven layers per island (sand / grass / dry litter (`dirt`) / path / rock; 2k albedo, 1k normal + ARM in
texture arrays), weights from coast distance, slope, height, ops and noise; side-projected rock on steep faces, macro variation (lush /
sun-bleached grass drift, brightness drift, a rotated second sample), dry patches (`dry`), desaturation (`sat`), wet band at the waterline.
`profile({ beach, beachH, height, rise, noise, relief, dunes, ... })`: `relief` = inland hummocks (m), `dunes` = beach dune ridges + berm (m).
Paths are carved (shallow trough, scuffed lip, trampled dry halo), not painted. `plateau(..., { clip })` gives sheer sea cliffs at the coast.
Layouts: `island/layouts.ts` (`LAYOUTS[id] = (B: IslandBuilder) => void`); builder verbs: `coast(pts)`, `profile({...})`, `T.plateau/flat/raise/path`,
`shape(layers)`, `place(name, x, z, ry, opts)`, `sprinkle(name, n, area, opts)`, `scatter(name, n, opts)`, `anchor(name, x, z)`,
`seaCliffs({ minTop, sink, step, tint, area })` (scanned cliff walls wherever the coast stands >= minTop m: squeezed along the shore, crest just
over the brink, thin brink collider), `cliffRocks({ minSlope, spacing, s, tint, minH, area })` (scanned boulders / outcrops leaned into banks).
Handcrafted: mercy_rock (`island/mercy.ts`), gull_spit + wreck_reef (`island/secrets.ts`; the reef wreck is a `buildShip('brig')`
with `setDamage(1)`, heeled, in `extras`). port_brindle, clawhold, mossjaw, furrowback, bluecoat_watch still use `genericIsland` (palm islet + pier).

## Ships (`gfx/ship.ts`, presets in `gfx/ship/presets.ts`)
```ts
buildShip(d: ShipDesign | ShipPresetId, o?: { detail?: 'near' | 'far'; figurehead?: boolean }): ShipModel  // figurehead: false = empty slot
SHIP_PRESETS: starter | marine | magpie | dinghy | sloop | cutter | brig | galleon
ship.figurehead.add(myCarving)   // slot on the forward face of the stem head: +z forward, +y up the raked stem, userData.size = suggested size (m)
```
ShipModel: `group`, `deckY`, `length`, `beam`, `bounds`, `cellToLocal(x, y)`, `localToCell(p)`, `buoyancyPoints`, `rails: ShipRail[]`
(`break()/repair()`, index = row*2 + (side>0)), `partObjects` (uid -> anchor), `lanterns`, `fx`, `masts`, `figurehead`, `setDamage(0..1 | design.damage)`
(scorch, sail holes, broken rails), `setWind(dir, strength)`, `update(dt, night)`, `debugGrid()`, `dispose()`.
`design.figurehead`: `gull` (carved in the kit) | `bust` | `whale` | `shark` (Poly Haven statues standing on the knee of the head) | `none`.
- Hull: lofted hull + bulwarks (planking runs on), 2k Poly Haven plank sets from `hullColor` (natural / blue / black / painted), copper or tar
  boot-top, wales + painted strake (galleon: 3 wales, gilt strake, closed lower-tier port lids), gilt trim for gold `trimColor`, framed gun ports
  (cheeks, lintel, hinged lid; cannon / long_nine only), stern windows (glazed lights, moulded frames, sill, cornice; name board on big hulls),
  rudder with pintle straps, stern lanterns (1 / 2 / 3 by size), knee of the head + head rails (beam >= 5), bitts + windlass or samson post,
  anchor, rope fenders (small boats), Poly Haven cannon GLB on gun parts.
- Rig: masts with iron bands and a doubling (cap, trestle / cross trees, D-shaped top on square rigs), fife rail + pin rails with belaying pins
  and coiled falls, shrouds on deadeyes with three-part lanyards over tarred channels + chain plates, ratlines, futtock + topmast shrouds,
  backstays, stays, bobstay, bowsprit shrouds, yards (sling, lifts, footropes on stirrups, braces through pendant blocks), gaff gear (jaws, mast
  hoops, throat / peak halyards, topping lift, 3-part mainsheet on a traveller). Every line is a tube (tarred standing, hemp running rigging);
  blocks have rope strops and iron eyes.
- Sails: rough_linen PBR (diff / nor / ARM), seams, tablings + bolt rope, corner patches, reef bands with tied reef points, stitched patches and
  mildew / salt stains by owner (Grandpa's biscuit patched, Admiralty tidy, Rook vain), billow, flutter, backlit translucency, damage holes.
Tris (procedural, GLB fittings / deck props excluded): starter 12.4k, marine (brig) 19.7k, magpie (galleon) 24.4k; `detail: 'far'` drops
rigging hardware, ropes detail and parts.

## Dev lab
`#dev=worldlab&what=<view>` (or `/tools/world/lab.html#what=<view>`: boots only this mode, immune to other modules' breakage).
Views: `model:barrel,chest` · `cluster` · `glb` · `props` · `big` · `prop:<name>` · `island:<id>` · `ship:<preset>` · `tex` · `kit`.
Params: `cam=yaw,pitch,dist[,tx,ty,tz]`, `night=1`, `time=`, `detail=far`, `dmg=0.5`, `rails=1.2.3`, `grid=1`, `wind=`, `spin=1`, `names=1`.
