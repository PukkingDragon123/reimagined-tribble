# src/cards — 3D combat cards

Physical 3D cards in a screen overlay: type-specific frames (pixel-art textures, soft toon light, thin coloured ink,
matte), a live 3D diorama in the window (the real performer does the skill), a sprung hand, the "card became the move"
play transition (the window becomes the world, then the frame breaks by type), a deck view. Import from `src/cards`.

## Entry points
| export | purpose |
|---|---|
| `createCardHand(host: CardHost, opts?: HandOpts): CardHand` (alias `createHand`) | the 4-card combat hand, bottom centre |
| `cardMesh(skillId: string, opts?: CardMeshOpts): Card` | one card object (`root` group, card space 1 x 1.4, `update(dt)`, `dispose()`) |
| `deckView(opts?: DeckViewOpts): DeckView` | browsable collection on a dark baize; flip a card to read it |
| `overlay` | the 3D layer: `retain()/release()`, `scene`, `camera`, `pixel`, `ink`, `rim`, `levels`, `exposure` |
| `acquireArt(id)`, `setArtBudget(n)` | live diorama atlas (2 tiles / frame default) |
| `STYLE`, `TYPES`, `preloadTypes()` | per-type look (accent, lettering, shatter kind, sfx); await preload to avoid pop-in |

```ts
import { createCardHand } from '../cards';
const hand = createCardHand(battle.cards, { camera, offsetX: 120 }); // per frame: hand.update(engine.realDt)
if (hand.blocksPointer) /* skip world clicks */; if (hand.busy) /* Esc / B belong to the hand */;
hand.visible = false; hand.dispose();
```

## CardHost (= combat's CardHandHost, src/combat/README.md)
`energy, maxEnergy, hand[], cooldown(id), cooldownMax(id), cost(id), canPlay(id), why(id), play(id, target?), unitFor(id),
aim(id), onChange(fn)`. `battle.cards` fits as is; `MockHost` (mock.ts) is the dev host.

## CardHand
`update(realDt)` · `setCards(ids)` · `dispose()` · `blocksPointer` (over a card / armed / pad focus) · `busy` (armed or a
transition flying) · `armed` (id | null) · `visible` · `press(slot)` · `cancel()`.
HandOpts: `camera` (world camera; default engine.camera) · `parent` (DOM for key glyph tags) · `size` · `glyphs` · `sound` ·
`tips` (dwell = the card turns over to show the rules inked on its back; default on; no DOM tooltip) · `offsetX` (px or
fn) · `live` · `onPlay(id, target)` · `transitionScale` (dev slow motion).

Controls: 1-4 / D-pad play slot; targeted cards arm (arc + ground ring), LMB / A confirms, same key quick-casts at the
host's aim, RMB / Esc / B cancels; hold RT = focus the hand (D-pad / stick moves, A plays). Can't afford: dim + shake +
`ui_error` + rumble. A cooldown that starts without our play (combat keys, wheel, scripts) still runs the transition;
our own play holds that until its cooldown starts (combat queues out-of-range plays).

## How it draws
- `overlay.ts` wraps `engine.composer.render` once (core untouched): prepare callbacks (live art atlas) -> portal pass
  (screen copy for the transition) -> cards into an HDR target -> composite. Default INK pass (`overlay.pixel = 1`):
  full-res, 1-px coloured outline round solid silhouettes + depth-step contours + lit lip + ACES + ordered dither.
  `overlay.pixel = 2+` = chunky pixel art; `0` = smooth 4x MSAA, no ink. Costs nothing while nothing retains it.
- Look: every card mesh and the diorama scene get the game's style layer (`gfx/style.ts stylize(root)`: toon terminator,
  colour lift, rim, matte floor); `assets.ts` pixelises every photo map at load (128 px, stretched contrast, posterised
  vivid ramp, NEAREST) so style.ts' pixelMap leaves them alone.
- `art.ts`: one world scene of diorama stages, 2048x912 atlas (256x304 tiles), round-robin 2 tiles / frame, priority for
  hovered / flying cards, paused when hidden. Creatures (GLB) can take ~20 s to appear under SwiftShader.
- `play.ts`: lift -> fly to the performer while flipping (diorama camera swings to the world camera) -> edge-on the window
  becomes a portal onto the world frame, zoomed on the performer, widening to identity -> `shatter.ts` breaks the frame
  by type (splinter, powder, burst, claw, planks, burn, splash, tear). ~0.6 s to the break; never blocks input.

## Dev
`#dev=cardlab` (hand on a mock fight) · `&view=gallery|one|deck` · `&type=fire` / `&id=` · `&hover=<slot>` ·
`&arm=<slot>` · `&play=<slot>&at=<s>` · `&slow=0.15` · `&cd=<slot>:<frac>`. `window.__cardlab`, `window.__cardHand` (DEV).

## Known gaps
- The overlay is outside engine.view / postfx: its ink is the overlay's own pass (not POSTU.uInk*); dioramas get no ink.
- Combat HUD captain panel (bottom left) covers slot 1 at 1280x720: pass `offsetX` from Battle.mountCards or shrink the panel.
- Creature GLBs (Dumpling, boar) take ~20 s to show in card windows under SwiftShader.
- Key glyph tags are DOM (ui/glyph prompts) above the cards; deck title is DOM text.
