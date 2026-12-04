# SETPIECES credits

Every third-party source used by `src/gfx/setpieces/*` (assets in `public/models/setpieces/`). All CC0 (public
domain); credited anyway. The geometry of the lighthouse, hut, bones, crab arena/claw/leg, Skyborn wings and shrine,
wreck, banners and all dressing timber/rope/iron is modelled in code (no third-party mesh).

## Models (Poly Haven, CC0) -> `public/models/setpieces/<file>.glb`
Converted by `art/setpieces/pipeline/build_glb.mjs` (config `art/setpieces/glb.json`: named nodes, meshopt
decimation, `__lod1` twins, 1k/2k texture atlases). Re-materialed at runtime (moss, salt, crust, limewash).

| file | asset | authors | used by |
|---|---|---|---|
| pier.glb | [Modular Wooden Pier](https://polyhaven.com/a/modular_wooden_pier) | Rico Cilliers | dock, dock_section |
| fort.glb | [Modular Fort 01](https://polyhaven.com/a/modular_fort_01) | Rico Cilliers | fort_wall, fort_tower, fort_gate |
| door.glb | [Large Castle Door](https://polyhaven.com/a/large_castle_door) | Tina | fort_gate, fort_tower |
| bust.glb | [Marble Bust 01](https://polyhaven.com/a/marble_bust_01) | Rico Cilliers | stone_head |

## PBR texture sets -> `public/models/setpieces/tex/<set>_{diff,nor,arm}.jpg`
Fetched + packed (GL normal, AO/rough/metal) by `art/setpieces/fetch_tex.py`; machine-readable list in
`art/setpieces/tex_credits.json`.

| set | source asset | authors | license |
|---|---|---|---|
| whitewash | Poly Haven [Worn Mossy Plasterwall](https://polyhaven.com/a/worn_mossy_plasterwall) | Amal Kumar | CC0 |
| limewash | Poly Haven [White Rough Plaster](https://polyhaven.com/a/white_rough_plaster) | Rob Tuytel | CC0 |
| rubble | Poly Haven [Rustic Stone Wall](https://polyhaven.com/a/rustic_stone_wall) | Dimitrios Savva | CC0 |
| bone | Poly Haven [Plaster Stone Wall 01](https://polyhaven.com/a/plaster_stone_wall_01) | Charlotte Baglioni | CC0 |
| statue | Poly Haven [Rock Boulder Dry](https://polyhaven.com/a/rock_boulder_dry) | Dimitrios Savva, Rico Cilliers | CC0 |
| crust | Poly Haven [Coral Mud 01](https://polyhaven.com/a/coral_mud_01) | Rob Tuytel | CC0 |
| thatch | Poly Haven [Reed Roof 04](https://polyhaven.com/a/reed_roof_04) | Rob Tuytel | CC0 |
| planks | Poly Haven [Weathered Planks](https://polyhaven.com/a/weathered_planks) | Dario Barresi, Dimitrios Savva | CC0 |
| paintwood | Poly Haven [Wood Peeling Paint Weathered](https://polyhaven.com/a/wood_peeling_paint_weathered) | Rob Tuytel, Dimitrios Savva | CC0 |
| linen, canvas | Poly Haven [Rough Linen](https://polyhaven.com/a/rough_linen) | colormass, Rico Cilliers | CC0 |
| sandblock | Poly Haven [Seaworn Sandstone Brick](https://polyhaven.com/a/seaworn_sandstone_brick) | Dimitrios Savva | CC0 |
| pitted | Poly Haven [Rock Pitted Mossy](https://polyhaven.com/a/rock_pitted_mossy) | Dimitrios Savva, Rico Cilliers | CC0 |
| slabs | Poly Haven [Monastery Stone Floor](https://polyhaven.com/a/monastery_stone_floor) | Amal Kumar | CC0 |
| beam | Poly Haven [Rough Wood](https://polyhaven.com/a/rough_wood) | Rob Tuytel | CC0 |
| sand | Poly Haven [Coast Sand 01](https://polyhaven.com/a/coast_sand_01) | Rob Tuytel | CC0 |
| coralwall | Poly Haven [Coral Fort Wall 01](https://polyhaven.com/a/coral_fort_wall_01) | Dimitrios Savva, Rico Cilliers | CC0 |
| moss | ambientCG [Moss003](https://ambientcg.com/view?id=Moss003) | Lennart Demes | CC0 |
| rope | ambientCG [Rope001](https://ambientcg.com/view?id=Rope001) | Lennart Demes | CC0 |
| net | ambientCG [Net002B](https://ambientcg.com/view?id=Net002B) | Lennart Demes | CC0 |
| verdigris | ambientCG [Metal058B](https://ambientcg.com/view?id=Metal058B) | Lennart Demes | CC0 |
| brass | ambientCG [Metal048C](https://ambientcg.com/view?id=Metal048C) | Lennart Demes | CC0 |
| iron | ambientCG [Metal053C](https://ambientcg.com/view?id=Metal053C) | Lennart Demes | CC0 |

## Dressing props (not owned here)
Lanterns, barrels, crates, cannon, anchor, lifebuoy, bucket, basket, fire pit and rocks placed by the set pieces are
the shared `src/gfx/models.ts` library (credited by its owner).
