# src/chars

## Creatures

Eight hand-authored lowpix creatures (woolwyrm "Dumpling", crabbit, bellowhog, lanternray, barnacow, gulliath,
puffgrouse, snapjaw), rigged + animated in lowpix (`art/lowpix/creatures/src/<id>.py` -> `<id>.json`), exported to
`public/models/creatures/<id>.glb` + `<id>_n.jpg` (normal map) + `<id>_eyes.png` (eye-state strip).
Realistic lit PBR (MeshStandardMaterial, Linear+mips, normal map), 2–7k tris, 1–2k atlases, 4–7 draw calls each.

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
woolwyrm `belch_charge` (hold) -> `belch` (`release` event = spawn the Big Belch fireball), `sleep`, `eat` ·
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
