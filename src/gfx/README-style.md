# gfx/style.ts — THE SALTCROWN LOOK (lead-owned)

Automatic: `installStyle(engine)` (main.ts) stylizes every scene passed to `engine.view()` every 12 frames, so new objects pick up the look on their own.
Ink is drawn in the post composite (`gfx/postfx.ts`, `POSTU.uInk*`).

```ts
import { stylize, pixelMap, celGrass, grassSpots, GRASS_PAL, STYLE, INK_OFF } from '../gfx/style';
stylize(root, { ink?: boolean })     // patch materials in place (idempotent); use it for offscreen/UI scenes the engine never views
pixelMap(tex, maxPx = 384)           // photo albedo -> pixel-art texture (null = image not loaded yet)
celGrass(spots, { pal: GRASS_PAL.tropic, ground: '#8a7a4a', blades, width, lean, flex, sheen, lodAt, lodNear, fade, sun })
grassSpots(n, x0, z0, x1, z1, (x, z) => groundYOrNull, { h: [0.28, 0.6], seed, dry })  // -> spots for celGrass
STYLE.uStEdge / uStSoft / uStMid / uStSat / uStRim ...  // global look uniforms (per-scene mood tweaks, restore on exit)
```

- Opt-outs:
  - `obj.userData.noStyle`: water, sky, VFX. The material is left untouched.
  - `obj.userData.noInk`: no outline.
  - `material.userData.noPixel`: keeps a smooth albedo.
  - `material.userData.pxMax`: forces the pixel size.
- Characters and creatures part the grass with `obj.userData.grassPush = true` (radius `userData.grassPushR`, default 0.9).
- Custom shaders: write `gl_FragColor.a = 1.0` for "ink me" and `INK_OFF` (0.995) for "no ink". The sea writes 0.
- Metal (`metalness >= 0.5`) keeps a rough glint (roughness floor 0.42). Everything else is matte (floor 0.72).
