# Bestiary credits

## Creature engine: OddWorld (the owner's own project)

The creatures are built, painted, rigged and animated by **OddWorld's creature engine**: repository
`automatic-disco`, `src/life/*`, by the owner (PukkingDragon123). It is ported whole into `src/chars/life/`:
- kit, sculpt, anatomy (vertebrate trunk/skull/limb profiles, coat, paint, face, parts), forms, morph (rig);
- creatureMesh, the titans async worker build, the procedural Animator (gaits, foot IK, spine/tail/wings/jaw,
  breathing, blinks, idle business), design, bestiary and species.

SALTCROWN changes to the port:
- `anatomy/flatEye.ts`: flat painted 2D eyes with plate lids and the KO cross.
- `species/brine*.ts`: the eight Wide Brine species, hand-designed from written-out data. They are original
  designs, not copies of OddWorld species.
- Matte paint (no wet or specular glints) and getup easing in the Animator.
- The IndexedDB cache name.

Every model is generated from that written data. Nothing is AI-generated, and no external mesh or texture is used:
the pixel-art pages are painted procedurally by the engine's painter (`anatomy/paint.ts`, `anatomy/coat.ts`).

| species | signature idea (data in `src/chars/life/species/brine.ts` + `brineBeasts.ts`) |
|---|---|
| woolwyrm (Dumpling) | belly furnace: fleece, pale ram horns, dark Suffolk face, amber bar-pupil dopey eyes, underbite tooth, ochre belly scutes, stubby plum bat wings, ember throat |
| crabbit | rabbit with a crab's saddle carapace and two pincer arms |
| bellowhog | pig whose snout is a pleated leather bellows ending in a brass-collared nozzle |
| lanternray | manta of the air: lofted wings, horn lobes, a belly that glows |
| barnacow | sea cow crusted with cratered barnacle clusters and kelp ribbons |
| gulliath | rowboat-sized gull: feathered two-bone wings, hooked bill with a red gonys spot |
| puffgrouse | round grouse with red combs and an orange air sac it inflates to float |
| snapjaw | moray: finned crest, needle teeth, a mouth that never quite closes |

## Dev viewer

`src/scenes/dev/bestiary.mode.ts` floor: Poly Haven [Leafy Grass](https://polyhaven.com/a/leafy_grass) (Charlotte
Baglioni, CC0), reused from `public/models/tex/leafy_grass_*` (already in the project). The grass tufts come from the
shared `gfx/style.ts` `celGrass`.

## Retired

The round-2 lowpix pipeline (`<id>.json`, `src/*.py`, `base/`, `out/` in this folder, kitbashed from the owner's CC0
lowpix example specs with Poly Haven photo detail) no longer ships. Its GLBs in `public/models/creatures/` were
removed; they remain in git history.
