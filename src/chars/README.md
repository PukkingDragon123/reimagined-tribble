# src/chars

## Characters (humans and the six races)

Every person is the owner's **Limbo Phobia** human (fictional-octo-train @2cc4367 `src/entities`, ported in
`src/chars/limbo/`): one skinned mesh of chamfered segments on Limbo's rig, painted per texel on Limbo's page (256 px
in-world, 512 px close-up, Nearest, native size, never downscaled): Limbo's low-poly lofted head (jaw, cheekbones, nose,
ears) with the PIXEL-ART painted face page and flat 2D painted eyes (no catch-light, no 3D eyeballs). The engine's style
layer (`gfx/style.ts`) adds the painted terminator, matte floor and coloured ink. Races are Limbo bodies by
proportion (giants, tiny round folk, long skyborn, stocky cogborn) plus race features: HEROKIT's GLB parts
(`herokit/raceparts.ts`) where they exist, else interim features built in Limbo's own kit (`limbo/gg/body.ts`
`raceSegs`, painted in `paint.ts` `racePx`): boar / raccoon / dog / cat muzzles, gilded crow beak, tusks, ears, tails,
folded skyborn wings, cog faceplate + antenna + boiler. A HEROKIT part supersedes its interim twin automatically.
Giants are sculpted, not only scaled (`Outfit.anat = { mass, belly }`, set by looks.ts for race 'giant'; `gg/body.ts`
`sculpt()`): extra rings on 16-sided segments (`Seg.round`) shape a low round belly, rib cage and pec shelf, a heavy
upper back and traps that swallow the neck, deltoids, biceps / triceps, a narrow elbow, forearm mass, a deep palm with
four separate thick fingers, glutes, quads, calves and heavy ankles. Garments hung on the trunk follow the sculpt.
Cost: 1 draw call + ~1.0–1.5k tris per person (giants ~3k) (+1 per held weapon; HEROKIT parts add their own meshes).

### Build (`character.ts`)

```ts
buildCharacter(look: CharLook, opts?: CharOpts): Character          // = new Character(look, opts); sync, parts load async
interface CharOpts {
  personality?: string;   // idle style: proud cocky serious guard aloof nervous lazy hyper sly cute feral robot ('' = Limbo fidgets)
  seed?: number; shadows?: boolean;
  weapon?: string | null; // override look.weapon (null = unarmed)
  detail?: 1 | 2;         // texture page: 1 = 256 px (crowds), 2 = 512 px (named chars, close-ups, portraits)
  lod?: number;           // 0 full, 1 coarse body (far crowds)
  raceParts?: boolean;    // HEROKIT parts (default true)
  secondary?: boolean;    // coat tails / long hair bones (default true)
}
```

### Character

```ts
root: THREE.Group            // add to the scene; move / turn this (faces +Z)
rig: HumanRig; mesh; bones: Record<string, Object3D>; dims; spec: BodySpec; look; height; radius (m)
weapon: WeaponId | null; weaponClass; personality; raceKit: RaceKit | null; racePartIds: string[]
ready: Promise<void>         // weapon + race parts attached
onEvent: (e: AnimEvent, anim: string) => void    // 'hit' | 'release' | 'step' | 'land' | 'end'
update(dt, { velocity?, lookAt?, inWater?, talking?, ground?(x, z) })   // every frame; velocity drives the gait
play(name, { loop?, speed?, onEvent?, dir?, hold? }): this;  stop(name?); isPlaying(name); anim
ragdoll(impulse?: Vector3, part = 'torso_u'); ragdolled; recover(): Vector3   // recover returns where it got up
setExpression(name, holdSec = 0)   // neutral smile happy grin surprised sad angry sleepy pain fear think wink cool dead
setWet(0..1); flash(color?, dur?, strength?); glow(color?, intensity?); setWings(clip)  // HEROKIT wing clips
hold(obj | null, hand: 'L' | 'R' = 'R', grip = 'auto'); sheathe(on = true)   // weapon away to hip / back, or drawn
attach(obj, bone = 'chest'); bonePos(bone, out?); headTop(out?)
setHeadHidden(v, keepHat = true); replaceHead(obj | null, keepHat = true)     // head swap hook (keeps the neck)
faceAnim = false                   // stop painted blinks / talk (far crowds)
dispose()
```

`attachPart(char, boneName, obj)` hangs `obj` on a bone (bone frame at the rig's unscaled size: metres, +Y up, +Z the
character's front, +X its left). Bone names: `hips spine chest neck head lids`, `uarmL farmL handL fing1L fing2L thumbL`
(and `R`), `thighL shinL footL` (and `R`), secondary `hair coat pack badge bust`. `JOINT_NAMES` lists the animated joints.

### Anims (`anims.ts`, `ANIM_LIST`)

Locomotion: `idle stand walk run sprint swim tread` (gait speed from `update`'s velocity). Combat: `attack_slash
attack_heavy heavy flurry windup tidefist_charge shoot aim throw block dodge hit stagger knockdown getup ko charge dash
leap dive sweep`. Emotes / talk: `cheer laugh point rally wave wave_off talk serious pose calm shrug salute bow clap
facepalm flex dance`. Work / life: `repair cook eat carry pick_up climb panic sit sit_idle kneel sleep`. Unknown names
warn once and idle. Strikes / shots pick the swing for the weapon class (blade, knives, pistol, long, spear, blunt,
heavy, fists). Events: `hit` (blow lands), `release` (shot / throw leaves), `step`, `land`, `end`.
Personality idles (`PERSONALITY_IDLE`): hands on hips, folded arms, hands behind, wringing, clasped, cocky lean, bounce,
feral crouch, robot, lazy slump; contact poses use Limbo's arm IK against the measured body (`rig.bodyExtents()`).
Harpoons stand upright like a staff and anchors ride the shoulder when nothing else plays.

### Looks, presets, weapons, portraits

```ts
bodySpec(look): BodySpec                    // looks.ts: CharLook -> Limbo appearance, proportions, outfit (+ RaceDress)
GRANDPA_WAKE, ROOK_MARROWBY, HESPER_VANE: CharLook      // presets.ts
PRESETS: Record<id, { name, look, personality?, title? }>   // grandpa rook vane marine1-3 pirate1-2 + ARENA_FIGHTERS
randomTownsfolk(seed, race?); marineGrunt(seed); pirateLook(seed); raceLineup(seed)
WEAPONS, WEAPON_IDS, weaponClass(id), loadWeapon(id), preloadWeapons(ids?), seatWeapon(id, mesh, side)  // weapons.ts
portrait(lookOrChar, { pose?: 'head' | 'bust' | 'full' | <anim>, expression?, size? = 256, bg?, t?, yaw? }): HTMLCanvasElement
portraitAsync(...): Promise<HTMLCanvasElement>   // resolves once weapon / race parts are in; clearPortraitCache()
```

Portraits render offscreen (detail 2 page, `stylize()`d like the game, own studio lights, HDR -> ACES, a coloured ink
line on the silhouette) to a transparent canvas, cached per look; `portrait()` returns at once and repaints the same
canvas when the async parts arrive.

```ts
import { buildCharacter } from '../chars/character';
import { PRESETS } from '../chars/presets';
const wake = buildCharacter(PRESETS.grandpa.look, { personality: 'serious' });
scene.add(wake.root);
wake.onEvent = (e) => { if (e === 'hit') combat.resolve(wake); };
wake.play('attack_heavy');
// every frame:
wake.update(dt, { velocity, lookAt: target.position, talking });
```

Dev: `#dev=charlab&show=crew|races|npcs|town|creatures|anims|idles|weapons|portraits|one|king` (PORT 5131), extras
`&char=<crewId|preset> &anim= &pers= &weapon=<id|none> &frame=head &expr= &detail=1|2 &t=<sec> &walk=<m/s>
&cam=yaw,pitch,dist[,tx,ty,tz] &atlas=1 &portraits=1 &psize= &ppose= &pexpr=` (see the header of
`src/scenes/dev/charlab.mode.ts`). Weapon models: `cd tools/chars && node weapons.mjs` (Poly Haven -> GLB, credits in
`art/chars/weapons.json`).


## Creatures

Eight hand-designed species on **OddWorld's creature engine** (the owner's automatic-disco `src/life`, ported whole to
`src/chars/life/`): woolwyrm "Dumpling", crabbit, bellowhog, lanternray, barnacow, gulliath, puffgrouse, snapjaw.
Every model is built from written-out bestiary data, nothing assembled at random:
- `life/species/brineBeasts.ts`: concept, genes, sliders, colours and form for each species.
- `life/species/brine.ts`: the recipe for each species. It writes out the trunk cross-sections, skull, limbs and coat,
  then adds each species' signature parts: Dumpling's ram horns, fleece, ember throat and tiny wings; the crabbit's
  pincers; the hog's bellows snout; the ray's glowing manta wings; the cow's barnacles; the bird wings; the moray's
  needle teeth.
- `life/species/brineRig.ts`: extra bones for those parts.

The engine sculpts, skins and pixel-paints each model: one matte Lambert page, NearestFilter, no wet or specular. The
style layer adds toon light and ink.

Building happens off the main thread: a quick placeholder shows first and is swapped in place when the full model
lands. Built models are cached in IndexedDB `saltcrown-creatures`. Bump `MODEL_CACHE.version` in
`life/titans/async.ts` after any recipe change, or add `&nocache` to the URL.

All eyes are **2D painted plates** (`life/anatomy/flatEye.ts`): a white, an iris that slides over it, a pupil and a
glint. Upper and lower lids are painted bands that blink and slant for each expression. KO shows a painted X.

The engine's `Animator` drives the motion: gaits with terrain foot IK, spine, tail, wings, jaw, breathing, blinks,
ears, idle business and flinch. `creatures.ts` layers the named clips and each species' habits on top as procedural
motions. Root `userData.grassPush = true`.

### API (`src/chars/creatures.ts`)

```ts
type CreatureId = 'woolwyrm' | 'crabbit' | 'bellowhog' | 'lanternray' | 'barnacow' | 'gulliath' | 'puffgrouse' | 'snapjaw';
const CREATURE_IDS: CreatureId[];
type EyeState = 'open' | 'blink' | 'happy' | 'angry' | 'ko' | 'wide' | 'sleep' | 'cross';

preloadCreatures(ids?: readonly string[]): Promise<void>   // build up front; resolves when the full models are in
buildCreature(id: string, opts?: { shadows?: boolean; outline?: boolean }): Creature   // sync; throws for unknown ids
clearCreatureCache(): void

class Creature {
  root: THREE.Group;              // add to scene, move/rotate this (faces +Z); never scale it (IK works in metres)
  ready: Promise<Creature>; loaded: boolean;
  height: number; radius: number; // metres (bars, collision)
  bones: Record<string, THREE.Bone>; clips: string[]; specialName: string; animName: string; tris: number;
  anim: Animator;                 // the engine animator (posture, curl(), probe() ... for special staging)
  onEvent: (e: string, clip: string) => void;   // 'hit' | 'release' | 'end' | 'puff:<node>'
  update(dt, { velocity?, lookAt?, inWater?, ground?: (x, z) => y }): void  // gait + foot IK on `ground` (default flat)
  play(name, { loop?, speed?, fade?, onEvent? }): this  // clip or alias: 'special', ability id, 'sprint', 'getup' (ko reversed)
  stop(name?): this; isPlaying(name): boolean;
  setExpression(e: EyeState | 'neutral'|'surprised'|'scared'|'dizzy'..., holdSeconds = 0): this
  setFlying(on): this              // gulliath / puffgrouse take off (lanternray always flies)
  setWet(v 0..1): this; flash(color?, dur?): this; glow(v): this   // glow: Dumpling's throat embers, the ray's belly
  mouthPos(out?), headTop(out?), bonePos(boneOrNode, out?): THREE.Vector3   // nodes: nostril_l/r, maw (defs.ts)
  attach(obj, boneOrNode): obj     // obj sized in metres
  dispose(): void
}
```

Clips: all have `idle walk run attack hit ko happy sleep eat`. Snapjaw also answers to `slither`/`slither_fast`;
lanternray to `fly`/`fly_fast`/`hover`.

Specials: play them by name, by `'special'`, or by the animal's ability id from `data/animals.ts`.
- woolwyrm `belch_charge` (hold): ribs swell, head goes up, wings flap and the throat embers glow; `puff:nostril_*`
  snorts. Then `belch`: jaw wide, recoil; its `release` event spawns the Big Belch fireball.
- crabbit `snip`
- bellowhog `pump` (`release`)
- lanternray `flash` (rears up; `release`), `glide`
- barnacow `headbutt` (`hit`, then dazed), `swim`
- gulliath `dive_steal` (`hit` = snatch), `glide`
- puffgrouse `inflate` (hold, floats up), then `deflate`
- snapjaw `lunge` (`hit`)

Clip timing, events, eye cues, glow keys and aliases live in `bestiary/defs.ts`. The motions are `MOTIONS` and
`SPECIES` in `creatures.ts`.

```ts
import { buildCreature, preloadCreatures } from '../chars/creatures';
await preloadCreatures(['woolwyrm']);
const dumpling = buildCreature('woolwyrm');
scene.add(dumpling.root);
dumpling.onEvent = (e) => { if (e === 'release') fx.fireballSplit(dumpling.mouthPos(), target, onHit); };
dumpling.play('belch_charge');            // ...later: dumpling.play('belch')
// every frame:
dumpling.update(dt, { velocity, lookAt: captain.position, ground: (x, z) => terrain.height(x, z) });
```

Dev viewer: `#dev=bestiary[&c=<id>][&clip=<clip>][&cam=close|combat|lineup|walk|strip][&n=<frames>][&t=<hour>][&yaw=&pitch=&dist=][&at=<s>][&nocache]`
(`walk`: back and forth over bumps; `strip`: chronophotograph filmstrip of the walk).

## Hero kit (`src/chars/herokit/*`, HEROKIT)

Hand-authored lowpix models (specs + generators in `art/lowpix/herokit/`, credits in `art/lowpix/herokit/CREDITS.md`),
post-baked to lit PBR GLBs in `public/models/herokit/` (base + normal + metal-rough + emissive maps).

### Race parts (`raceparts.ts`)
```ts
RACE_PARTS: RacePart[]          // manifest: id, race, url, bone, offset/rot/scale, fit, mirror, replacesHead, variant, idle, ref
attachRaceParts(character, race | partIds, { variant?, s?, headS?, prop?, shadows?, merge? = true, tint? }): Promise<RaceKit>
  // tint: { feather, tip } recolours tintable parts (skyborn wings: cream -> feather, slate tips -> tip); pass
  //       looks.ts raceDress wings.col / wings.tip (Madame Talon: 0x4a3a5a / 0xc23b2e). Still one draw call.
  // RaceKit: { parts: {def, inst, holder}[], merged: SkinnedMesh[], update(dt), play(clip, {loop, fade, speed}) -> n,
  //            clips(), dispose() }
racePartsForLook(look): string[]  // part ids for a CharLook (beastkin variant crow | boar | raccoon, skyborn wings...)
measureHead(rig) / measureBone(rig, bone, y0, y1)   // fit measurements (metres, bone frame)
preloadRaceParts(ids?)
```
- Parts hang on the rig's bone Object3D directly (a holder Group per part; `def.mirror` adds an L/R mirrored copy).
  `replacesHead` parts collapse the rig head (bone scale 1e-3 + compensating group): face, hair and lids vanish, the
  bone keeps turning the new head. CHARS' `Character` wraps this through its proxy head and `setHeadHidden`.
- Draw calls: every part mesh is baked by `merge.ts mergeRigid()` into ONE rigidly skinned mesh per texture atlas on
  the character root (the lowpix part nodes become its bones and keep animating, hidden). Race sets share one atlas
  (`bake.py --set`: `cog_body` = boiler + pauldrons + pistons, `gill_set` = crest + cheeks + fins), carried by
  `models/herokit/<set>.glb`. Extra draw calls per character: gillfolk 1, beastkin 1, skyborn 1, cogborn 2.
- Parts: `gill_crest`, `gill_cheeks`, `gill_forearm_fin` (mirror) · `sky_wings` (one wing, worn mirrored; clips
  `folded` (idle) | `open` | `flap` | `glide`; fit 'back' = own size, moved onto the measured back) · `cog_head`
  (replaces head), `cog_boiler`, `cog_pauldron` (mirror), `cog_piston` (mirror) · `beast_crow` (Rook Marrowby),
  `beast_boar` (Bristlebarr), `beast_raccoon` (Mags): replace the head, clips `idle` | `flare`.

```ts
import { attachRaceParts } from '../chars/herokit/raceparts';
const kit = await attachRaceParts(rig, 'skyborn');          // or ['beast_crow'], or 'beastkin' + { variant: 'boar' }
kit.play('open', { loop: false, fade: 0.6 });               // per frame: kit.update(dt); on removal: kit.dispose()
```

### Merge helpers (`merge.ts`)
`mergeRigid(owner, meshes, { shadows }) -> SkinnedMesh[]` · `disposeMerged(list)` · `unifiedMaterial(mat)` (one DoubleSide
alpha-tested material per atlas) · `tintedMaterial(mat, feather, tip)` (cached two-tone variant) · `atlasMaterial(setName)`
(loads a race-set carrier) · `atlasesUsed(root)`.

### The Ledger King on the Ledgerstone (`ledger.ts` + `../voidKing.ts`, `../voidBody.ts`)
The King is a VOID ENTITY: a human-shaped hole in the world. A smooth lofted silhouette (`voidBody.ts`: trunk, neck and
skull as one surface, long-fingered hands) skinned to a HumanRig (preset `LEDGER_KING`, tall and gaunt), drawn as a
light-drinking black (`userData.noStyle` / `noInk`; shader writes alpha 0.995) with a faint deep blue-black depth and a
few slow drifting pale ledger-line glints seen as through a window; its outline frays (a torn, rising fringe of back
faces pushed out past the silhouette) and ink tendrils drift off like ink in water (Points, alpha-safe blending). Two flat pale 2D eyes (stern
almond plates on the head bone) blink and narrow. No robe, crown, coat or paper. Seated clips are HumanRig action poses
(`anims.ts` `king_*`); writing leaves pale glints at the fingertips, the tear and the rewind throw ink and light.
```ts
import { buildLedgerSet, KING_CLIPS, LEDGER_URLS, loadLedgerKing } from '../chars/herokit/ledger';
const set = await buildLedgerSet({ detail: true });   // stone + roots + ivy/candles + the void King seated on top
scene.add(set.root);  set.play('rewind');             // KING_CLIPS: idle | write | gaze_down | rewind | tear_page
set.update(dt);       set.eyes(v3);  set.seat;  set.king?.part('head');  set.dispose();
// standalone (no stone):
import { buildVoidKing } from '../chars/voidKing';
const k = await buildVoidKing();  scene.add(k.root);  k.seat(seatTopY);  k.play('write');  k.update(dt);
// k.eyes(v3), k.head (bone: lights follow it), k.part('handR'), k.char (the Character), k.dispose()
```
Dev: `#dev=charlab&show=king&clip=idle|write|gaze_down|rewind|tear_page[&t=<sec>]`, `#dev=herokit` (V views, C clips).
`addDetail(material, { set: 'models/tex/<polyhaven id>', tile, bump, albedo, rough, fade })` adds triplanar Poly Haven
photo detail (albedo / normal / roughness) to a lit material for close-ups.

Dev lab: `#dev=herokit` (lineup of every race + the Ledgerstone; V views, C King clips, 1-6 part clips, T turntable;
console `__herokit.retint('Skyborn', 0x4a3a5a, 0xc23b2e)` tries a wing tint).
Rebuild: `cd art/lowpix/herokit/src && python3 <beast|skyborn|cogborn|gillfolk|ledgerstone>.py && python3 bake.py <slug...>`
(then `python3 bake.py --set cog_body cog_boiler cog_pauldron cog_piston` / `--set gill_set gill_crest gill_cheeks gill_forearm_fin`).
