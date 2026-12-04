# src/ui — SALTCROWN UI kit

**The UI is made of 3D objects from the pirate world** (owner correction #5, FINAL): plaques and signboards on rope,
plank boards, pinned parchment, tags on twine, bottles of rum, a coin pouch, the captain's logbook, oak picture frames.
Pixel-painted matte surfaces (hand-placed ramps: grain, grooves, rivets, stitches, foxing), thin coloured ink hulls,
real cast shadows, the shared style layer (`gfx/style.ts stylize`), spring / hinge / pendulum motion. Text stays DOM but
is laid INTO the object (carved oak, engraved brass, gold leaf on lacquer, burned plank, ink on paper) and moves with it.
Techniques learned from the owner's Lerfolese `src/ui3d` (pixel surfaces, chamfered slabs, ink hulls, springy bodies);
objects and designs are Saltcrown's own. Gallery: `#dev=uikit&page=<deck|kit|art|gauges|paper|talk|wheel|log|notice|icons|live|wipes>`
(`&bg=flat` skips the sea backdrop on slow machines).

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

## Live 3D objects (src/ui/live.ts) — models shot live into a 2D canvas (house look via craftify), re-shot only while moving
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
| `button(label, onClick, { style: 'brass' \| 'wood' \| 'red' \| 'iron' \| 'gold' \| 'leather' \| 'black' \| 'teal' \| 'paper' \| 'ink', icon?, glyph?, size?, hang? })`, `setLabel`, `flashPress` | 3D plaque on a tarred backing board (engraved brass, carved oak, gilded lacquer...); lifts, wobbles, squashes; `hang: true` = on rope from a nail, swings |
| `panel({ title, icon, skin: 'wood' \| 'oak' \| 'parch' \| 'leather' \| 'stone' \| 'blueprint' \| 'dark' \| 'glass', width, height, close, straps })` -> `Panel` (`.body`, `open()`, `close()`) | 3D board per skin (planks + oak rails + brass brackets, pinned parchment / blueprint, stitched leather, slate, sailcloth), brass or burned-plank title plate |
| `tabs(items, onChange)`, `list(items, o)`, `grid(items, { cols, slots })` | tooled-leather tab plaques (LB/RB), inked rows with a brass pointer, inventory slots |
| `tip(el, { title, body } \| () => ...)`, `showTip`, `hideTip` | a torn parchment scrap held by a brass tack (pad focus too) |
| `bar(kind, { value, max, segments, size })` -> `Bar.set(v)` | a shelf of corked bottles (rum = hp, sea water = hull...) draining bottle by bottle, sloshing; `size: 'sm'` = one tide-glass tube |
| `slider`, `toggle`, `selector`, `field` | settings controls: slider = tarred batten + brass track + forged rider (`rail`), toggle = iron hasp whose bolt shoots home (`latch`), selector = burned plank |
| `ticker(el, value)` -> `.set(v)` | rolling number |
| `toast(text, kind, { icon, sub })` | card tags on twine from a nail (swing in); kinds info / good / bad / gold (leather) / bounty / codex (slate) |
| `modal(o)`, `confirm(o)`, `nameEntry(o)` | promises; the card is a pinned parchment sheet |
| `dialogue.play(lines)` -> `{ choices, last, to }` | tarred plank board + nailed parchment, oak-framed portrait, name burned into a plank, choices on paper slips |
| `scroll({ title, kind })` -> `.para() .objectives() .reward() .unroll() .roll()` | quest / deal scroll (3D rollers: rolled paper on a turned oak rod, brass finials; the bottom one spins as it unrolls) |
| `poster({ name, reward, portrait })` -> `.setState('clean' \| 'torn' \| 'stitched')` | bounty poster = save page |
| `radial.open(items, { title, hold })` -> id | command wheel: brass plaques around the cursor, a brass name plate (mouse / RS) |
| `worldLabel(obj3d, text, { kind: 'prompt' \| 'name' \| 'tag', action, offset })` | tags pinned to 3D: prompts on a tarred plank, `tag` = card on twine |
| `hudResources(parent, kinds)`, `chip(kind)`, `crewToken({ name, hp, maxHp, key, portrait, color })`, `cooldownOverlay(el)` | HUD: plank tags with rolling numbers, gold = leather coin pouch (coins drop in), crew = oak frame + tide-glass health vial; cooldown = tar draining down the slot behind a brass level line |
| `pauseMenu.poll() / open() / openSettings()` | captain's log (leather boards, page blocks, silk ribbon) open on a walnut chart table |
| `paperSheet(w, h, { tone, edge, folds, stains })`, `TEX` | unique aged paper canvases; texture URLs |
| `silhouette(who, color, 'dusk' \| 'print')`, `portraitInto(slot, src)` | portrait fallback: brass captain relief on a dusk sea, or an inked engraving (posters) |

## Craft toolkit (src/ui/craft) — build your own UI objects
| API | Purpose |
|---|---|
| `new Prop(el, builder, { pad, hang?, hangX?, hover?, lift?, shadow?, mirror?, z? })` | bind a lit 3D object to a DOM element: drawn into a canvas behind its content, one shared UI camera + light rig, re-rendered only while it moves. `.press() .kick(k) .hover(on) .invalidate() .rebuild() .destroy()`, springs `.swing .lift .sq .wob`, hooks `.onFrame(dt)` / `.beforeRender()` |
| `propOf(el)`, `uiLight({ key, amb })`, `craftStats()` | the prop of an element, UI light level, debug counts |
| builders (`craft/things.ts`): `plaque(style)`, `slip()`, `board(skin)`, `nameplate('brass' \| 'plank' \| 'gold')`, `tag(kind)`, `frame()`, `logbook({ pages })`, `desk()`, `talkBoard(page)`, `rail(get)`, `latch(get)`, `roller({ spin })` | the kit's objects |
| HUD builders (`craft/hudthings.ts`): `statShelf(kind, count)`, `tideTube(kind)`, `coinPouch()` (`.pouch.drop(n)`), `chipTag(kind)`, `crewFrame()` | live gauges |
| surfaces (`craft/surf.ts`): `Surf` (tone-indexed pixels: `set/shift/setT/bevel/inkEdge/line/toCanvas`), `RAMP`, painters `wood planks brass iron screw rivet nail groove parchment leather sailcloth slate waxSeal ropeBand`, `pxTex`, `TEXEL` (2 css px per texel) | paint pixel-art textures |
| geometry (`craft/geo.ts`): `slab(w, h, d, { shape, cut, bevel })` (face group 0 / sides 1), `slabPoly`, `sheet`, `turned`, `rope(points, r)`, `inkHull(mesh, t, color)`, `matte(map)`, `sideMat(kind)`, `plainMat(kind)`, `INKC` | world units = CSS px |
| `craftify(root)` (`craft/restyle.ts`) | any model -> house look (stylize + ink hulls); the studio applies it to every live object and icon bake |

```ts
import { Prop } from '../ui/craft/stage';
import { plaque } from '../ui/craft/things';
const el = h('button', 'my-btn', parent, 'Hoist');                 // layout / focus / text stay DOM
new Prop(el, plaque('red'), { hang: 16, pad: 12, mirror: el.firstElementChild as HTMLElement });
```

## Asset pipeline (tools/ui-assets)
- `node tools/ui-assets/fetch.mjs` — downloads CC0 sources (Poly Haven textures/models, ambientCG, game-icons) into `.cache`.
- `node tools/ui-assets/bake.mjs [filter]` — runs jobs in headless Chromium (same studio code): `mat:*` (UI textures),
  `icon:item:* icon:glyph:* icon:ink:* icon:hw:* icon:prompt:* icon:cursor icon:list` (stills + `src/ui/gen/iconList.ts`),
  `mdl:*` (runtime GLBs), `preview:*` (not shipped). Filter = job prefix, e.g. `node bake.mjs icon:prompt:`.
- Credits: CREDITS.md, section "UI".
