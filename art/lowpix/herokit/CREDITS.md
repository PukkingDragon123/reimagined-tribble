# HEROKIT credits

All herokit models are hand-authored lowpix specs (this folder; generators in `src/`), built with the owner's tool
**lowpix** (repo PukkingDragon123/symmetrical-goggles) and post-baked to lit PBR GLBs by `src/bake.py`
(normal / metal-rough / emissive maps derived from the painted atlas). No AI-generated geometry or textures.

## Kitbash bases (lowpix `examples/`, the owner's own specs)
| Model (public/models/herokit) | Bases |
|---|---|
| gill_crest, gill_cheeks, gill_forearm_fin (+ gill_set atlas) | lionfish, anglerfish |
| cog_head, cog_boiler, cog_pauldron, cog_piston (+ cog_body atlas) | robot, pot_golem |
| beast_crow | ibis_scribe, rexhood_bunny |
| beast_boar | soul_bull, pipe_otter |
| beast_raccoon | pipe_otter, rexhood_bunny |
| sky_wings | voltwing_wyvern, duskmoth_griffin |
| ledger_king | withered_commander, monolith |
| ledgerstone, ledgerstone_roots, ledgerstone_dressing | monolith, icebreaker |

## Photobash sources (lowpix `photo` paint layers, fetched through the Poly Haven API)
Poly Haven, CC0 1.0 (https://polyhaven.com/license):
- `rusty_metal_03`, `rusty_metal`, `brown_leather`: cogborn brass set
- `leather_white`: gillfolk skin and fin membranes
- `metal_plate`, `rough_linen`, `brown_leather`, `rusty_metal`: the Ledger King
- `rock_face`: the Ledgerstone (also the runtime triplanar detail, `public/models/tex/rock_face_*`)
- `bark_brown_01`: the Ledgerstone roots (also the runtime triplanar detail, `public/models/tex/bark_brown_01_*`)
