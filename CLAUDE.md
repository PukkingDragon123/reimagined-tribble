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
- NEVER lazy primitive shapes (raw boxes/cylinders/spheres stuck together) as final art. Models are professional: custom geometry,
  lofted/lathed/extruded forms, bevels, trims, wear, detailed textures. Water is realistic (PBR reflection, depth absorption,
  refraction, SSS crests, foam breakup). Benchmark: Sea of Thieves / AC Black Flag.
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
- `core/save.ts` posters: `makePoster(label)`, `list()`, `rewindTo(id)`, `repair(id)`; tear rules.
- `core/util.ts`: rng (seeded), lerp, damp, clamp, easing, `tween()` timeline helper.
- `data/*`: content (types.ts, races, crew, skills/cards, animals, items, islands, story/dialogue). Content lives in data, not in scenes.
- `gfx/*`: ocean, sky/weather, realistic PBR materials (materials.ts), pixel particles, textures, props, island terrain, ship model.
  (gfx/toon.ts is DEPRECATED: do not use toonMat/addOutline in new code.)
- `chars/*`: Limbo Phobia HumanRig port (6 races), anims, ragdoll, creatures, portrait renders.
- `ui/*`: theme.css, procedural UI textures, components (panel, scroll, poster, button, dialogue, radial, toast, glyphs), cards, transitions.
- `scenes/*`: one file (or folder) per Mode: menu, codex, prologue, sail, island(town/ruins/wild/arena), combat, blueprint, training, rewind.
- `combat/*`: real-time crew battle sim (used by prologue, sail boarding, island fights, arena).

## Art direction (OWNER-CORRECTED — overrides anything else)
- Target look = the owner's 3D games **Lerfolese** and **Limbo Phobia** (LATEST commits): **realistic and detailed**. Steal their
  assets, materials and code first (scratchpad clones). **NO anime, NO cel/toon shading, NO ink outlines.**
- Models: game-ready mid/low poly with baked detail (normal maps carry the fine detail). Budgets: small prop 800–3k tris ·
  large prop/tree 2–8k · characters as Limbo Phobia · ship 15–40k · hero set piece ≤60k. Sources: Lerfolese `assets/models`
  (Poly Haven GLBs + `lab/` conversions), Limbo, Poly Haven; decimate with lowpix
  `python -m lowpix convert <glb|polyhaven:id> --style realistic --tris <budget> --atlas 1024` (or `pixel-hd` at ≥1024 atlas
  for the "realistic pixel" look, like Lerfolese `lab/Barrel_01.glb`: 2k tris, 512×1024 detailed atlas). Never chunky.
- Textures: HIGH-RES realistic PBR sets (albedo + normal + roughness + AO): 1k standard, 2k hero/ship/terrain, 512 only for
  tiny props. Linear filtering + mips + anisotropy 8 (NearestFilter only on pixel-hd atlases). NEVER 128 px maps or chunky
  low-density pixel art (owner rejected that barrel). Painted wear/grime/moss is fine on top of real photo detail.
- Materials: lit MeshStandardMaterial/Physical with the full map set; metal only on brass/iron; wet/clearcoat where it fits.
- UI (OWNER CORRECTION #4): **pixel-art UI like OddWorld's UI kit** (automatic-disco `src/ui/kit/*`: px.ts, panel.ts, style.ts,
  model3d.ts, floatIcon.ts, pixelart.ts), NOT photoreal. Icons and UI objects are real 3D models rendered INTO the UI as crafted
  pixel art (OddWorld model3d pixel pass, crisp, integer-scaled); live physics objects (anchor on a chain, lantern, compass) stay,
  drawn as pixel art. Alagard for titles/dialogue, pixel fonts for small labels. Never generic or AI-looking.
- Eyes: ALL eyes are 2D (flat painted pupils/whites on the face, OddWorld-style flat pupil plates). No realistic or cartoony 3D eyeballs.
- Creatures: OddWorld's creature engine (automatic-disco `src/life/*`: sculpt kit, anatomy, forms, procedural anim) with
  hand-designed species data. Buildings: handcrafted like Lerfolese `src/models/village.js` (rubble plinths, tiled roofs, planked
  doors, chimneys, hand-placed clutter, asymmetry, sag, weathering), lit realistically. No generic kit boxes.
- Lighting: physical sun + sky/HDRI env (PMREM), soft shadows, SSAO/GTAO, fog/mist, volumetric shafts, subtle bloom, ACES, filmic grade.
- Characters: ported from Limbo Phobia's HumanRig (humanRig/humanLooks/humanAnim/humanRagdoll). Races vary in proportion
  (giants, tiny round cook, winged skyborn, finned gillfolk, brass cogborn) but are rendered realistically.
- Source repos: ALWAYS the latest commit/branch (scratchpad clones updated). Plants/props: borrow from Lerfolese first.
- 2D pixel particles are allowed for VFX, coloured/lit to read as real smoke, fire, water.
- Palette: natural; tropical sea blues, sand, weathered wood, brass; storms slate; night moonlit with warm lantern light.
- Mood: handcrafted, cinematic, strange, funny, dangerous. Comedy in animation timing and writing; danger in lighting and sound.
- UI is physical and realistic: real wood grain, worn brass, stitched leather, aged parchment, bounty posters, blueprint tables,
  compass parts. Real shadows, depth/parallax, buttons press down, paper unrolls. Context-specific UI per activity.
  Never flat default HTML. Never emoji. UI surfaces are crafted pixel art (see UI rule above). Item icons = 3D renders of
  real models (pre-rendered to public/icons). Glyph icons = game-icons.net (CC BY, credited) rendered embossed/stamped with real lighting.
  Nothing may look AI-generated or programmer-drawn.

## World canon (keep consistent)
- Sea: **the Wide Brine**, ringed by the **Wall of Weather**. Slice region: **the Cradle Shoals**.
- Currency: Gold (G). Bounties in Gold. Navy: **the Azure Admiralty** ("Bluecoats").
- **Ambrose Greywake, "Grandpa Wake"** — the Last Saltcrown (former Pirate King). Mysterious, funny (naps mid-sentence, pickled eggs,
  calls everyone "sprout"), terrifying when serious (sky dims, sea goes still). Power: *Tidefist* — punches carry the weight of the sea.
- **Dumpling** — a Woolwyrm (fat sheep-dragon: tiny wings, stubby legs, huge belly, dumb face). Attack: *Big Belch* — one huge fireball
  that splits into 5 near the target. Commands: attack, follow, defend, distract, move-to, protect captain, retreat.
- **The Ledger King** — a dark, gaunt HUMAN figure (no robe, no paper; original design: tailored dark coat, iron crown, ink-black hands, 2D pale eyes) — god-like ruler atop the **Ledgerstone** (giant cubic root-wrapped stone, main menu). Rewinds time after death;
  saves are his ledger pages = bounty posters. "Every debt is paid. Every page can be torn."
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
