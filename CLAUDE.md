# SALTCROWN — engineering + art bible (read fully before coding)

3D pirate crew roguelike for Steam PC (Electron later). Three.js 0.186 + TypeScript + Vite. No external engine.
Original IP inspired by the *spirit* of big-adventure pirate stories (freedom, comedy, strange races, emotional crews,
huge battles). Never copy names/designs from existing works. Everything here is original.

## Commands
- `npm run typecheck` (must pass for your files) · `npx vite build`
- Dev deep-link: `http://localhost:PORT/#dev=<modeId>&k=v` boots straight into a mode with a dev save (see src/main.ts).
- Screenshot check: `PORT=51xx node tools/shot.mjs "#dev=sail" out.png [waitMs] [w] [h]` (own PORT per agent: 5101-5199).
  Look at your screenshots. Iterate until it looks premium. Never ship something you have not looked at.

## Hard rules
- PC game feel: keyboard+mouse AND controller (Gamepad API) for every interaction. No mobile UI, no touch layouts.
- Font: **Alagard** (`font-family: var(--font-title)`) is the main font for titles, names, buttons, dialogue.
  Pixel fonts in `public/fonts/pixel/` for small numbers/labels (`--font-pixel` = NanoPlus, `--font-mono` = RoyaltyMono).
  Pixel fonts render at integer px sizes (16/24/32/48). Use `image-rendering: pixelated` on pixel art.
- Real sounds only (files copied from the owner's projects, CC0/licensed). Never synthesize music/SFX. See `src/core/audio.ts`.
- Own only the files/dirs assigned to you. Shared files (`src/core/*`, `src/data/types.ts`, `src/main.ts`) — read-only
  unless your brief says otherwise; if you need a change, add it in your own file or note it in your report.
- NEVER lazy primitive shapes (raw boxes/cylinders/spheres stuck together) as final art, never shiny surfaces. Models are
  crafted: custom geometry, lofted/lathed/extruded forms, bevels, trims, wear, pixel-art textures. Water: our wave sim,
  stylized (saturated tropical bands, crisp foam, stepped glints). See "Art direction" — it is FINAL.
- Asset pipeline: real CC0 assets first (Poly Haven API: api.polyhaven.com) converted to the house style with the owner's tool
  lowpix (repo PukkingDragon123/symmetrical-goggles). No asset? Author a detailed lowpix JSON spec. Credit everything in CREDITS.md.
- No `any`-soup: types are loose (strict off) but keep public APIs typed.
- Performance target: 60fps on a mid GPU at 1080p. Reuse geometries/materials, instance repeated props, no per-frame allocations in hot loops.

## Architecture (singletons, import directly)
- `core/engine.ts` `engine`: renderer, post (bloom+grade+letterbox), loop, `engine.view(scene,camera)`, `shake()`, `hitstop()`, `slowmo()`, `timeScale`, `time`.
- `core/modes.ts` `modes`: `register(id, () => Mode)`, `go(id, params?, {transition})`. A Mode owns its THREE.Scene, camera, DOM root.
  Transitions: `'fade' | 'ink' | 'paper' | 'cut'` (DOM overlays in ui/transitions).
- `core/input.ts` `input`: action map over KB/mouse/gamepad. `input.down/pressed/released(action)`, `input.axis2('move'|'look')`,
  `input.mouse` {x,y,ndcX,ndcY,wheel,buttons}, `input.device` 'kbm'|'pad', `input.glyph(action)` → label for prompts. Pad virtual cursor.
- `core/audio.ts` `audio`: `sfx(id, {vol,rate,pos?})`, `music(id)` crossfade, `ambience(id, vol)`, `listener(pos)`.
- `core/state.ts` `G` (run state, JSON-serializable), `newGame()`, `bus` events, `meta` (permanent unlocks).
- `core/save.ts` posters: `makePoster(label, locationName, thumb?)`, `list()`, `rewindTo(id)`, `repair(id)`; tear rules.
- `core/util.ts`: rng (seeded), lerp, damp, clamp, easing, `tween()` timeline helper.
- `data/*`: content (types.ts, races, crew, skills/cards, animals, items, islands, story/dialogue). Content lives in data, not in scenes.
- `gfx/*`: style.ts (THE LOOK: stylize, pixelMap, celGrass), ocean, sky/weather, materials, pixel particles, textures, props,
  island terrain, ship model. (gfx/toon.ts: only WIND/windTick are live; toonMat/addOutline are legacy no-ops.)
- `chars/*`: Limbo Phobia HumanRig port (6 races), anims, ragdoll, creatures, portrait renders.
- `ui/*`: theme.css, procedural UI textures, components (panel, scroll, poster, button, dialogue, radial, toast, glyphs), cards, transitions.
- `scenes/*`: one file (or folder) per Mode: menu, codex, prologue, sail, island(town/ruins/wild/arena), combat, blueprint, training, rewind.
- `combat/*`: real-time crew battle sim (used by prologue, sail boarding, island fights, arena).

## Art direction (OWNER CORRECTION #5, FINAL — overrides every earlier art rule, briefs and READMEs)
- Look: **detailed + stylized, "PS2–PS3 era", fantasy and colourful, beautiful**. In between: NOT photoreal, NOT cartoon/anime.
  References = the owner's own games, LATEST commits: **Lerfolese** (look: painted light, pixel-art textures, coloured ink) and
  **Limbo Phobia** (pipeline/quality: HumanRig, pixel texture pages, bright light, rich materials). Learn their techniques;
  do NOT clone them 1:1 — Saltcrown has its own pirate-fantasy identity and must look BETTER than both.
- Shared look layer (lead): `src/gfx/style.ts` — the engine auto-stylizes every viewed scene (`installStyle` in main.ts):
  painted terminator on direct light (shade / half-tone / light), matte floor (no gloss, no clearcoat), saturation lift,
  clean sky rim, cool shade side, **pixel-art albedo** (`pixelMap`: posterised hue-shifted bands, no orphan pixels,
  ~72 texels/m, NearestFilter). Coloured **ink outline** in the post composite (thin, a deep shade of what it outlines).
  Opt-outs: `userData.noStyle` (water, sky, VFX), `userData.noInk`, `material.userData.noPixel`. Don't hand-tune PBR.
- Models: low/mid-poly, faceted, strong silhouettes, real structure (lofted/lathed/extruded, bevels, trims, sag, wear).
  Budgets: small prop 800–3k tris · large prop/tree 2–8k · characters as Limbo HumanRig · ship 15–40k · set piece ≤60k.
  NEVER lazy primitive stacks, NEVER shiny/glossy surfaces (metal = brass/iron only, rough). CC0 sources (Poly Haven,
  Lerfolese `assets/models`) are fine as a BASE: the style layer converts them; reshape/repaint so they fit.
- MODEL + TEXTURE CRAFT (owner, newest — the bar for every character, creature and prop): **LOW-POLY but BEAUTIFUL,
  well modelled, HAND-PAINTED textures.** Like a pro low-poly artist: few, well-placed polygons with a designed silhouette
  (heads: skull, brow, cheekbone, jaw, nose planes; animals: distinct masses, joints, muzzle planes). The texture does the
  heavy lifting: painted on per-part UV islands with baked soft top light + AO (dark crevices, light top planes), warm
  highlights / cool shadows, edge highlights on ridges, painted detail (brows, lashes, lip line, blush, wrinkles, fur
  direction strokes, wool curls, scale rows, seams, stitching, wear). Crisp texels (NearestFilter) at 256–512 per
  character/creature. Never noise fills, never flat single colours, never blob shapes, never boxes.
  Budgets: humans 1.5–4k tris, animals 1–4k, hero creature (Dumpling) ≤6k.
- Textures: pixel-art (hand-painted pixel pages, lowpix `pixel-hd`, or photo albedo through `pixelMap`). Never 128 px mush,
  never smooth photoreal skin/stone. Ramps: cool violet shadows, warm gold lights, rich natural colour.
- Grass/flora: dense and alive (style.ts `celGrass` + GFX-WORLD flora: branch structure + pixel leaf-spray cards, flowers,
  reeds, palms). Ground colour = grass root colour. No empty ground anywhere.
- Characters: Limbo Phobia HumanRig with its low-poly head + PIXEL-ART painted face page. Races vary in proportion.
  **No realistic heads, no sculpted pores, no 3D eyeballs.** ALL eyes are 2D (painted / flat plates), creatures too.
- Creatures: OddWorld's creature engine (automatic-disco `src/life/*`) with hand-designed species; pixel-painted, matte.
- Buildings: handcrafted (Lerfolese `village.js` approach: plinths, tiled roofs, planked doors, chimneys, clutter, asymmetry,
  sag, weathering), pirate-tropical. No generic kit boxes.
- Lighting: bright sun + colourful sky light, soft shadows, light AO, mist, sun shafts, subtle bloom; vivid grade (no
  desaturating "realism" grade). Water: our wave sim, styled — saturated tropical bands, crisp foam shapes, stepped glints.
- UI (OWNER, FINAL): **mostly 3D OBJECTS from the pirate world** (Lerfolese `src/ui3d/*` + OddWorld/Limbo UI philosophy):
  plaques, signboards on rope, bottles, pouches, chests, logbooks, wax seals, chains; pixel-art textured, matte, inked, lit,
  physics motion (springs, hinges, chains). Text is crisp Alagard carved/painted/forged INTO objects, few words.
  NEVER DOM boxes with text, never circles/round widgets, never photoreal UI, never emoji, never flat default HTML.
- 2D pixel particles allowed for VFX (smoke, fire, water), coloured and lit to sit in the scene.
- Mood: handcrafted, strange, funny, dangerous. Comedy in animation timing and writing; danger in lighting and sound.
  Nothing may look AI-generated, empty, or programmer-drawn.

## World canon (keep consistent)
- Sea: **the Wide Brine**, ringed by the **Wall of Weather**. Slice region: **the Cradle Shoals**.
- Currency: Gold (G). Bounties in Gold. Navy: **the Azure Admiralty** ("Bluecoats").
- **Ambrose Greywake, "Grandpa Wake"** — the Last Saltcrown (former Pirate King). Mysterious, funny (naps mid-sentence, pickled eggs,
  calls everyone "sprout"), terrifying when serious (sky dims, sea goes still). Power: *Tidefist* — punches carry the weight of the sea.
- **Dumpling** — a Woolwyrm (fat sheep-dragon: tiny wings, stubby legs, huge belly, dumb face). Attack: *Big Belch* — one huge fireball
  that splits into 5 near the target. Commands: attack, follow, defend, distract, move-to, protect captain, retreat.
- **The Ledger King** — a VOID ENTITY: a human-shaped hole in the world (light-drinking black, edges fraying like ink in water,
  faint deep-blue depth with drifting pale ledger-line glints, two flat pale 2D eyes). NO robe, NO crown, NO coat, NO paper —
  nothing like any existing "hidden king". God-like, atop the **Ledgerstone** (giant cubic root-wrapped stone, main menu).
  Rewinds time after death; saves are his ledger pages = bounty posters. "Every debt is paid. Every page can be torn."
- Races: Humans, **Gillfolk** (fish-folk), **Beastkin**, **Giants**, **Skyborn** (winged), **Cogborn** (robots).
- Islands: **Mercy Rock** (tutorial, lighthouse), **Port Brindle** (town inside a sea-giant's ribcage), **Clawhold** (arena in a
  giant crab shell), **Mossjaw Ruins** (skyborn ruins, shrine), **Furrowback Key** (wild animals), **Bluecoat Watch** (marine fort).
- Rival: **Captain Rook Marrowby, "the Gilded Gull"** (vain crow-beastkin, ship *The Magpie's Due*). Marine: **Lt. Hesper Vane**.
- Starting ship: *The Soggy Biscuit* (dinghy-sloop).

## Controls (default)
KBM: LMB move/attack/select · RMB command/focus · WASD move · Space dodge · Shift block · 1–4 cards · Q/E cycle crew · Tab all crew ·
F (hold) command wheel · R (hold) retreat · Z tactical zoom · M map · Wheel zoom · E interact (outside combat) · Esc pause/back.
Pad: LS move · RS cursor/camera · A confirm/attack · B dodge/back · X interact/throw · Y companion · LB block · RB cycle crew ·
LT command wheel · RT card focus · D-pad cards 1–4 · Start pause · View map.

## Agent workflow (parallel agents share this repo)
- Work ONLY in the files/dirs your brief assigns. Never edit another agent's files; never run git commands that change state (no commit/stash/checkout/reset) — the lead commits.
- New Mode = new file `src/**/<name>.mode.ts` exporting `export const MODE_ID = '<id>'` and `export default () => new XMode()`.
  It is auto-registered (src/scenes/index.ts globs it) — do not edit index.ts or main.ts.
- Document your public API in `src/<yourdir>/README.md` (signatures + 1-line purpose + usage snippet). Later agents read only that.
- Verify visually with tools/shot.mjs on your own PORT. Fix console errors you cause. Keep `npm run typecheck` clean for your files.
- Headless Chromium uses SwiftShader (software GL): slow fps there is expected; judge looks, not fps. Keep real-GPU perf in mind anyway.
- Final report: terse (what exists, API entry points, known gaps). No essays.
