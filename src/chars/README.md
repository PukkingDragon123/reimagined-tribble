# src/chars

## Characters (humans and the six races)

Every person is the owner's **Limbo Phobia** human (fictional-octo-train @2cc4367 `src/entities`, ported in
`src/chars/limbo/`): one skinned mesh of chamfered segments on Limbo's rig, painted per texel on Limbo's page (256 px
in-world, 512 px hd, Nearest, native size, never downscaled), lit PBR (no toon, no outlines). Races are Limbo bodies by
proportion (giants, tiny round folk, long skyborn, stocky cogborn) plus race features: HEROKIT's GLB parts
(`herokit/raceparts.ts`) where they exist, else interim features built in Limbo's own kit (`limbo/gg/body.ts`
`raceSegs`, painted in `paint.ts` `racePx`): boar / raccoon / dog / cat muzzles, gilded crow beak, tusks, ears, tails,
folded skyborn wings, cog faceplate + antenna + boiler. A HEROKIT part supersedes its interim twin automatically.
Cost: 1 draw call + ~1.0–1.5k tris per person (+1 per held weapon; HEROKIT parts add their own meshes).

### Build (`character.ts`)

```ts
buildCharacter(look: CharLook, opts?: CharOpts): Character          // = new Character(look, opts); sync, parts load async
interface CharOpts {
  personality?: string;   // idle style: proud cocky serious guard aloof nervous lazy hyper sly cute feral robot ('' = Limbo fidgets)
  seed?: number; shadows?: boolean;
  weapon?: string | null; // override look.weapon (null = unarmed)
  detail?: 1 | 2;         // texture page: 1 = Limbo in-world 256 px (crowds), 2 = Limbo hd 512 px (named chars, close-ups)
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

Portraits render offscreen (HDR, ACES, own studio lights) to a transparent canvas, cached per look; `portrait()` returns
at once and repaints the same canvas when the async parts arrive.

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

Dev: `#dev=charlab&show=crew|races|npcs|town|creatures|anims|idles|weapons|portraits|one` (PORT 5131), extras
`&char=<crewId|preset> &anim= &pers= &weapon=<id|none> &frame=head &expr= &detail=1|2 &t=<sec> &walk=<m/s>
&cam=yaw,pitch,dist[,tx,ty,tz] &atlas=1 &portraits=1 &psize= &ppose= &pexpr=` (see the header of
`src/scenes/dev/charlab.mode.ts`). Weapon models: `cd tools/chars && node weapons.mjs` (Poly Haven -> GLB, credits in
`art/chars/weapons.json`).


## Creatures

Eight hand-authored lowpix creatures (woolwyrm "Dumpling", crabbit, bellowhog, lanternray, barnacow, gulliath,
puffgrouse, snapjaw), rigged + animated in lowpix (`art/lowpix/creatures/src/<id>.py` -> `<id>.json`), exported to
`public/models/creatures/<id>.glb` + `<id>_n.jpg` (normal map) + `<id>_orm.jpg` (R = baked AO, G = per-texel
roughness, baked from per-part/style rules in each generator's `ROUGH` list) + `<id>_eyes.png` (eye-state strip).
Realistic lit PBR (MeshStandard; fleece/fur class = MeshPhysical with `sheen`), Linear+mips, 2–8k tris
(Dumpling 7.9k, 2048² atlas), 1–2k atlases, 4–8 draw calls each (one SkinnedMesh per material class:
solid/fur/card/wet/glow/metal/eyeL/eyeR). `CreatureCfg` (`bestiary/defs.ts`) knobs: `mats` (part regex -> class),
`rough` (class roughness without ORM), `ormRough` (class multiplier on the ORM roughness), `ao`, `fur`
({sheen, roughness, color}), `normal`, `glowBase`, `pool` (additive ground light-spill decal under a node, follows glow).

### API (`src/chars/creatures.ts`)

```ts
type CreatureId = 'woolwyrm' | 'crabbit' | 'bellowhog' | 'lanternray' | 'barnacow' | 'gulliath' | 'puffgrouse' | 'snapjaw';
const CREATURE_IDS: CreatureId[];
type EyeState = 'open' | 'blink' | 'happy' | 'angry' | 'ko' | 'wide' | 'sleep' | 'cross';

preloadCreatures(ids?: readonly string[]): Promise<void>   // load GLBs up front (else the model pops in when ready)
buildCreature(id: string, opts?: { shadows?: boolean }): Creature   // sync; throws for unknown ids
clearCreatureCache(): void

class Creature {
  root: THREE.Group;              // add to scene, move/rotate this (faces +Z)
  ready: Promise<Creature>; loaded: boolean;
  height: number; radius: number; // metres (bars, collision)
  bones: Record<string, THREE.Bone>; clips: string[]; specialName: string; anim: string; tris: number;
  onEvent: (e: string, clip: string) => void;   // 'hit' | 'release' | 'step' | 'end' | 'puff:<node>'
  update(dt, { velocity?, lookAt?, inWater? }): void   // locomotion blend by speed, look-at, wading/swim, eyes, glow
  play(name, { loop?, speed?, fade?, onEvent? }): this  // clip or alias: 'special', ability id, 'sprint', 'getup' (ko reversed)
  stop(name?): this; isPlaying(name): boolean;
  setExpression(e: EyeState | 'neutral'|'surprised'|'scared'|'dizzy'..., holdSeconds = 0): this
  setFlying(on): this              // gulliath: fly clip as locomotion + 1.4 m rise
  setWet(v 0..1): this; flash(color?, dur?): this; glow(v): this   // glow: woolwyrm maw / lanternray belly + lure
  mouthPos(out?), headTop(out?), bonePos(bone, out?): THREE.Vector3
  attach(obj, bone): obj           // obj sized in metres, parented to a joint
  dispose(): void
}
```

Clips: all have `idle walk run attack hit ko happy` (eel: `slither`/`slither_fast` behind walk/run; lanternray:
`fly`/`fly_fast`). Specials (play by name, `'special'`, or the animal's ability id from `data/animals.ts`):
woolwyrm `belch_charge` (hold; belly inflates, cheeks puff, maw embers + ground ember pool, `puff:nostril_*` snorts)
-> `belch` (`release` event = spawn the Big Belch fireball), `sleep`, `eat` ·
crabbit `snip` · bellowhog `pump` (`release`) · lanternray `flash` (`release`), `glide` · barnacow `headbutt`
(`hit`), `swim` · gulliath `dive_steal` (`hit` = snatch), `fly`, `glide` · puffgrouse `inflate` (hold, floats up) ->
`deflate` · snapjaw `lunge` (`hit`), `swim`.
Per-creature tuning (scale, materials, clip events/eye cues/glow keys, aliases) lives in `bestiary/defs.ts`.

```ts
import { buildCreature, preloadCreatures } from '../chars/creatures';
await preloadCreatures(['woolwyrm']);
const dumpling = buildCreature('woolwyrm');
scene.add(dumpling.root);
dumpling.onEvent = (e) => { if (e === 'release') fx.fireballSplit(dumpling.mouthPos(), target, onHit); };
dumpling.play('belch_charge');            // ...later: dumpling.play('belch')
// every frame:
dumpling.update(dt, { velocity, lookAt: captain.position });
```

Dev viewer: `#dev=bestiary[&c=<id>][&clip=<clip>][&cam=close|combat|lineup][&t=<hour>][&yaw=&pitch=&dist=][&at=<s>]`.
Rebuild a model: `cd art/lowpix/creatures/src && python3 <id>.py` (`--quick` preview, needs the lowpix repo; see lpkit.py).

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

### The Ledger King on the Ledgerstone (`ledger.ts`, `detail.ts`)
```ts
import { buildLedgerSet, KING_CLIPS, LEDGER_URLS, loadLedgerKing } from '../chars/herokit/ledger';
const set = await buildLedgerSet({ detail: true });   // stone + roots + ivy/candles + the King seated on top
scene.add(set.root);  set.play('rewind');             // KING_CLIPS: idle | write | gaze_down | rewind | tear_page
set.update(dt);       set.eyes(v3);  set.seat;  set.dispose();
```
`addDetail(material, { set: 'models/tex/<polyhaven id>', tile, bump, albedo, rough, fade })` adds triplanar Poly Haven
photo detail (albedo / normal / roughness) to a lit material for close-ups.

Dev lab: `#dev=herokit` (lineup of every race + the Ledgerstone; V views, C King clips, 1-6 part clips, T turntable;
console `__herokit.retint('Skyborn', 0x4a3a5a, 0xc23b2e)` tries a wing tint).
Rebuild: `cd art/lowpix/herokit/src && python3 <beast|skyborn|cogborn|gillfolk|king|ledgerstone>.py && python3 bake.py <slug...>`
(then `python3 bake.py --set cog_body cog_boiler cog_pauldron cog_piston` / `--set gill_set gill_crest gill_cheeks gill_forearm_fin`).
