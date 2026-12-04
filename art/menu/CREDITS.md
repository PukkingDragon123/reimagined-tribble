# Credits: main menu, codex, rewind (scenes/menu)

All third-party assets below are CC0 (public domain) unless noted. Thanks to their authors.

## Textures (Poly Haven, CC0, https://polyhaven.com)
| Asset | Used for | Path |
|---|---|---|
| jolcham_oak_bark_01 (2k, re-encoded) | menu trunks (moss blended on top) | public/models/menu/tex/mossbark_* |
| forest_leaves_02 | forest floor, creatures diorama floor | public/models/terrain/ (shared) |
| mossy_rock | moss drifts on floor/bark, creatures plinth | public/models/terrain/ (shared) |
| cobblestone_floor_01, white_sandstone_blocks_02 | codex Races diorama | shared texture sets |
| wood_floor_deck, dark_wood | codex Crew / Items dioramas | shared texture sets |
| coast_sand_01, coral_fort_wall_01 | codex Islands diorama | shared texture sets |
| monastery_stone_floor, castle_wall_slates | codex Factions diorama | shared texture sets |
| old_planks_02 | codex Items diorama | shared texture sets |

All photo albedos are converted to pixel art at runtime by the shared style layer (gfx/style.ts `pixelMap`).

## Models
| Asset | Source | Path |
|---|---|---|
| grass_clumps | Poly Haven `grass_medium_01` (CC0), via the owner's Lerfolese `assets/models` | public/models/menu/grass_clumps.glb |
| fern_02 | Poly Haven `fern_02` (CC0), via Lerfolese | public/models/menu/fern_02.glb |
| trees, bushes, rocks, roots, props in the dioramas | shared Poly Haven GLBs (gfx/models.ts, credited by GFX) | public/models/... |
| parrot | original; authored as a lowpix spec by MENU (art/menu/src/parrot.py, owner's lowpix tool), flat painted 2D eyes | public/models/menu/parrot.glb |
| tree trunks, plinths, lanterns, pins, forged/carved lettering | original procedural geometry (scenes/menu/forest.ts, diorama.ts, word.ts, cinetext.ts) | code |

## Code / technique
- `cinetext.ts`: forged/carved Alagard lettering, technique adapted from the owner's Lerfolese `src/ui3d/cinetext.js` (owner's own code).
- Grass carpet: shared `celGrass` (gfx/style.ts, lead).

## Fonts
- Alagard by Hewett Tsoi (free for use, see public/fonts credits).

## Sound (OpenGameArt.org, CC0; files copied from the owner's Limbo Phobia audio set, see its CREDITS-AUDIO.md)
| Menu id | Limbo file | Pack / author |
|---|---|---|
| ledger_book_1-4 | book_1-4 | "50 RPG sound effects", Kenney, https://opengameart.org/content/50-rpg-sound-effects |
| quill_scratch_1 | scrape_s_1 | "202 More Sound Effects", OwlishMedia, https://opengameart.org/content/202-more-sound-effects |
| ink_dark_1-3 | dark_1-3 | "Dark Ambiences", Ogrebane, https://opengameart.org/content/dark-ambiences |
| creak_long_1 | creak_long_1 | "Creaky Door Hinge Spooky", w.forster, https://opengameart.org/content/creaky-door-hinge-spooky |
| king_whisper_1-4 | whisper_1-4 | Limbo Phobia CC0 set (pack listed in its CREDITS-AUDIO.md) |
| paper_tear_1-4 | paper_1-4 | Limbo Phobia CC0 set (pack listed in its CREDITS-AUDIO.md) |
| wing_flutter_1 | flutter_1 | Limbo Phobia CC0 set (pack listed in its CREDITS-AUDIO.md) |
