# scenes/menu — main menu, codex, rewind (agent MENU)

Modes (auto-registered): `menu.mode.ts`, `codex.mode.ts`, `rewind.mode.ts`. Data: `src/data/codex.ts`. Credits: `art/menu/CREDITS.md`.
All scenes are viewed through `engine.view()`, so the shared style layer (gfx/style.ts) stylizes them; opt-outs used here:
puddles (`noStyle`, water), cine lettering (`noStyle` + `noInk`, own matte forged shader).

## Modes and params
| id | params | what |
|---|---|---|
| `menu` | `{ from? }` | dusk forest hollow, Ledgerstone + Ledger King (`buildLedgerSet`), carved SALTCROWN title on the stone, forged 3D words hung on a lantern-lit trunk (Continue = bounty poster, only with a suspended run). New Voyage = sign the ledger with the quill → `startVoyage`. |
| `codex` | `{ cat?: CodexCat, id?: string, all?: '1', from? }` | ink flood → themed 3D diorama per category, subject on a plinth, lore page. Q/E or LB/RB tabs, Up/Down list, drag / RS turn, wheel / RT/LT zoom, click / X inspect, Esc / B back. `all=1` shows every page (dev). |
| `rewind` | `{ frame?: HTMLCanvasElement, cause?, where?, resumed?, demo? }` | frozen frame drains to ink, the King speaks, save posters hang as bounty posters; tear one → `save.rewindTo`, losses, repair-once, suspend & quit. |

Dev: `#dev=menu`, `#dev=codex&all=1&cat=creatures`, `#dev=rewind&demo=1`.

## Run flow (`flow.ts`)
```ts
startVoyage(name, transition?)      // newGame → prologue (fallback combat 'prologue_wake', then sail/island)
resumeRun(transition?)              // G → rewind if a death is pending, else where the run stands
fallToRewind({ cause?, where? })    // CALL THIS ON PARTY DEATH: freezes the frame, goes to 'rewind'
peekSuspended(): RunState | null    // stored run without loading it
resumeTarget(run?) -> { id, params? } · grabFrame(maxW?) -> Promise<canvas|null>
```

## Codex data (`src/data/codex.ts`)
```ts
CODEX: CodexEntry[]; CODEX_BY_ID; CODEX_CATS   // {id, cat, name, title, lore[], facts[[label,value]], show, starter?}
codexKnown(id): boolean                       // starter || meta.codex has id
syncCodex(run = G): string[]                  // unlocks from run state; returns fresh ids (codex toasts them)
```
Unlock ids (push into `meta.codex` from gameplay to reveal a page): `race:<raceId>`, `crew:<crewId>`, `creature:<id>`,
`island:<id>`, `faction:<id>`, `item:<id>`, `legend:<id>`.

## Reusable pieces
```ts
// 3D lettering (Alagard, extruded + bevelled + dark backing; styles forged | iron | carved | ivory)
cineText(str, { height, maxW?, depth?, bevel?, style?, backing?, glow? }): THREE.Group   // userData {size:[w,h], U, depth}
disposeCine(group)
// a menu item as a hanging 3D object (MenuProp: hover/press/kick/turn/tear/reset/update/screenRect/dispose)
new WordProp(label, { height, maxW, desc?, seed? })      // forged word on iron pins, caption on hover
new PaperProp({ w, h, art, nail?, cord?, tearAt?, glow? }) // tearable paper sheet (posters, pages); setArt(canvas)
wantedArt(info, W?, H?) -> Promise<canvas>                // bounty poster art · fontsReady
// codex dioramas
new Diorama(scene); await dio.apply(cat); dio.setPlinth('drum'|'column'|'none', r); dio.ink = k; dio.update(dt, cam)
THEMES[cat]; inkify(root) / uninkify(root)                // ink silhouette for locked pages
// forest + atmosphere
buildForest({ trunks, clear?, view?, puddles?, giants?, bowl?, seed? }) -> { group, trunks, groundY(x,z), update, dispose }
trunkGeometry(spec), barkMaterial(), forestTex(path, srgb, rx, ry)
new Fireflies(n, origin, box) · new MistSheets(cards) · new Shafts(beams) · new Lightning(scene).strike(cam, target) · new LitterFx(center, r, groundY)
new Birds(scene, opts)                                    // parrots (flat 2D eyes) + wheeling birds
new LedgerSigning().run() -> Promise<name|null>           // the quill + book name signing (KBM typing, pad letter rail)
openSettings() -> Promise<void>                           // settings book (shared pause menu), installSettingsHooks()
registerMenuSounds()                                      // adds paper_tear, quill_scratch, king_whisper, ledger_book, wing_flutter, creak_long, ink_dark
```

## Known gaps
- Codex lore page, list and tabs are UI-kit DOM panels (pixel-art kit), not yet 3D objects.
