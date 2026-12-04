# src/cards — credits (lead merges into CREDITS.md)

## Textures (pixelised at load by assets.ts `pixelize`; sets built by src/cards/tools/prep_textures.py)
- Poly Haven (CC0): `rough_linen` (fist bandage), `fabric_leather_02` (animal hide), `black_painted_planks` (ship planks) — polyhaven.com
- ambientCG (CC0): `Metal047B` (fire scorched iron) — ambientcg.com
- Ship deck planks reused from `public/models/ship` (Poly Haven `wood_floor_deck`, CC0; credited by the ship owner)
- UI kit sets `public/ui/pbr/*` (iron, brass, gold, leather, leatherred, darkwood, wood, paper, velvet): UI agent's CC0 sources
- Procedural (ours): ember map, frost normal, rope, claw gashes, drop shadow

## Glyphs
- game-icons.net (CC BY 3.0), via `public/ui/glyph/*.svg` (sword, gun, fist, paw, ship, fire, water, heart) — credited by the UI kit

## Fonts
- Alagard (Hewett Tsoi), NanoPlus, RoyaltyMono, QuestSquare, ScrollPixel — `public/fonts` (credited by the font owner)

## Sounds (data/sounds.ts ids; files from the owner's projects)
- card_play, card_draw, card_hover, card_shuffle, whoosh, ui_error; shatter sets: blade_cut, sword_hit, wood_hit, gun_shot,
  punch, leather, growl, wood_break, rope_snap, fire_ignite, sizzle, splash_small, glass_clink, paper_rustle

## Code references
- Ink post pass after OddWorld `src/ui/kit/model3d.ts` (owner's repo automatic-disco); card behaviour after Lerfolese
  `src/ui3d/cards3d.js` / `cardinspect.js` (owner's repo)
