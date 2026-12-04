# src/ui — SALTCROWN UI kit

Physical, realistic UI: real CC0 photo textures at full resolution (wood, brass, leather, parchment), detailed PBR
models photographed by one studio rig (icons, prompts, hardware), live 3D objects with spring / verlet physics.
No pixel art, no ink outlines. Gallery: `#dev=uikit&page=<deck|kit|gauges|paper|talk|wheel|log|notice|art|icons|live|wipes>`.

```ts
import { button, panel, icon, glyph, hangAnchor, dialogue, pauseMenu } from '../ui';   // everything is exported from src/ui/index.ts
```

## Setup (lead / main.ts)
- `import './ui'` once: installs textures (CSS vars), transitions (`modes.transition`), toasts (bus `'toast'`).
- Gameplay modes: `if (pauseMenu.poll()) return;` at the top of `update()`; skip world clicks while `uiBlocked()`.
- `dialogue.portraits = (who, mood) => canvas | img | url` (CHARS portrait renders; fallback = `silhouette()`).
- Interactive DOM carries class `ui-block` (input.ts treats the pointer over it as "over UI").

## Core
| API | Purpose |
|---|---|
| `ui.layer(name)`, `ui.clear(name)`, `ui.onTick(fn)`, `ui.sfx(id, vol?, rate?)`, `ui.zoom` | layers in `#ui`, per-frame tick (after the mode update), sounds |
| `h(tag, cls?, parent?, content?, attrs?)` | DOM helper |
| `new FocusNav(root, opts)`, `uiBlocked()`, `topNav()`, `onArrow(el, fn)` | spatial focus for keys / d-pad / stick; A = click, B = back |
| `transition('cover' \| 'reveal', 'fade' \| 'ink' \| 'paper' \| 'cut')`, `inkFlood(o)` | mode transitions (installed into `modes`) |

## Icons and prompts (studio stills, picked for the DEVICE size: CSS px x DPR x UI zoom)
| API | Purpose |
|---|---|
| `icon(name, size = 32, { finish?: 'ink' \| 'brass', glyph?, cls? })` | span with the still: items = real models, glyphs = brass reliefs, ink = stamps on paper |
| `iconURL(name, px, finish?)`, `setIcon(el, name)`, `itemIcon(itemId, size)`, `hasIcon(name)`, `ICON_NAMES` | |
| `glyph(action \| Glyph, { size?: 'm' \| 'l', text?, cls? })` | live input prompt: typewriter key / mouse / Xbox / PS button, swaps with the device and settings |
| `keyGlyph('E')`, `padGlyph('A' \| 'LB' \| '✕' \| 'D↑', 'xbox' \| 'ps')`, `prompt(action, 'Talk')`, `glyphMode()` | |
| `promptURL(stillName, cssH)`, `PROMPT_ICONS` | raw prompt stills (`public/icons/prompt/<name>-48\|96.png`) |

Sizes: `.glyph { --gh: 36px }` (`.l` 54px); override `--gh` per context. Wide stills (Shift, Space, LB...) are 2:1.

## Live 3D objects (src/ui/live.ts) — models photographed live into a 2D canvas, re-shot only while moving
All are real `<button>`s (FocusNav / pad A / Enter click them), take `tip`, and return `{ el, hit, kick(k?), destroy() }`.
```ts
hangAnchor({ parent, x, y, label: 'Weigh anchor', onClick })        // anchor on a verlet chain from a brass eye plate at (x, y)
hangLantern({ parent, x, y, label: 'Lantern', lit: true, onToggle })   // click toggles the flame; .toggle(), .lit
compassDial({ parent, size: 230, heading: 0, onClick })             // needle follows the pointer, settles north; .setHeading(rad)
bottleBob({ parent, size: 200, onClick })                           // message in a bottle bobbing on the swell
floatIcon({ model: 'chest' | () => Promise<Object3D>, name: 'Hold', onClick, size: 112, sound? })
  // -> { el, setBadge(n), setOn(b), lock(b), ping(), setName(s), destroy() }: bobs + turns, lifts / tilts to the pointer, squashes on press
```
Hanging objects: drag to swing (pointer capture), brushing past pushes them, they knock on the panel; swing is
limited so they stay inside their canvas. Models: `public/ui/models/*.glb` (`glb(id)`), else `models.ts build(id)`.

## Studio + models (offline bakes and live shots)
| API | Purpose |
|---|---|
| `bake(root, w, h?, pose?)` -> canvas | finished still: rig, ACES, MSAA, depth AO, rim, drop shadow |
| `shoot(root, canvas, pose)`, `shootInto(root, g2d, w, h, pose, shadow?)` | live frame into a 2D canvas (no allocation) |
| `ShotOpts` | `{ yaw, pitch, roll, fill, dx, dy, shadow, ao, rim, key, exposure, camera?, lock? }` |
| `models.ts`: `build(name)`, `glb(id)`, `mat(pbrName, o)`, `lathe/extrude/tube/rrect/planarUV`, `ITEM_DEFS`, `HW_DEFS`, `PROMPT_DEFS`, `KEY_IDS` | catalogue of photographed models |

## Components
| API | Purpose |
|---|---|
| `button(label, onClick, { style: 'brass' \| 'wood' \| 'red' \| 'paper' \| 'ink', icon?, glyph?, size? })`, `setLabel`, `flashPress` | physical buttons (lift, press, glint, sounds) |
| `panel({ title, icon, skin: 'wood' \| 'oak' \| 'parch' \| 'leather' \| 'stone' \| 'blueprint' \| 'dark' \| 'glass', width, height, close, straps })` -> `Panel` (`.body`, `open()`, `close()`) | framed board with brass plate, parallax tilt |
| `tabs(items, onChange)`, `list(items, o)`, `grid(items, { cols, slots })` | leather tabs (LB/RB), focusable rows, inventory slots |
| `tip(el, { title, body } \| () => ...)`, `showTip`, `hideTip` | tooltips (pad focus too) |
| `bar(kind, { value, max, segments, size })` -> `Bar.set(v)` | glass tube stat bar with ghost drain |
| `slider`, `toggle`, `selector`, `field` | settings controls |
| `ticker(el, value)` -> `.set(v)` | rolling number |
| `toast(text, kind, { icon, sub })` | paper slips; kinds info / good / bad / gold / bounty / codex |
| `modal(o)`, `confirm(o)`, `nameEntry(o)` | promises |
| `dialogue.play(lines)` -> `{ choices, last, to }` | talk box with portrait cameo, typewriter, choices |
| `scroll({ title, kind })` -> `.para() .objectives() .reward() .unroll() .roll()` | quest / deal scroll |
| `poster({ name, reward, portrait })` -> `.setState('clean' \| 'torn' \| 'stitched')` | bounty poster = save page |
| `radial.open(items, { title, hold })` -> id | compass-card command wheel (mouse / RS) |
| `worldLabel(obj3d, text, { kind: 'prompt' \| 'name' \| 'tag', action, offset })` | DOM tags pinned to 3D |
| `hudResources(parent, kinds)`, `chip(kind)`, `crewToken({ name, hp, maxHp, key, portrait, color })`, `cooldownOverlay(el)` | HUD |
| `pauseMenu.poll() / open() / openSettings()` | captain's logbook pause + settings |
| `paperSheet(w, h, { tone, edge, folds, stains })`, `TEX` | unique aged paper canvases; texture URLs |
| `silhouette(who, color, 'dusk' \| 'print')`, `portraitInto(slot, src)` | portrait fallback: brass captain relief on a dusk sea, or an inked engraving (posters) |

## Asset pipeline (tools/ui-assets)
- `node tools/ui-assets/fetch.mjs` — downloads CC0 sources (Poly Haven textures/models, ambientCG, game-icons) into `.cache`.
- `node tools/ui-assets/bake.mjs [filter]` — runs jobs in headless Chromium (same studio code): `mat:*` (UI textures),
  `icon:item:* icon:glyph:* icon:ink:* icon:hw:* icon:prompt:* icon:cursor icon:list` (stills + `src/ui/gen/iconList.ts`),
  `mdl:*` (runtime GLBs), `preview:*` (not shipped). Filter = job prefix, e.g. `node bake.mjs icon:prompt:`.
- Credits: CREDITS.md, section "UI".
