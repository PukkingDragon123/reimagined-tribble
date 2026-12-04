# gfx/setpieces — landmark set pieces

Hand-made landmark models in the realistic house look (lit PBR on CC0 photo sets, no toon/outlines). Each piece is a
`THREE.Group` with its base on y = 0, front toward +Z, shared geometry/materials across instances, gameplay data in
`userData`. Hero pieces get an automatic far LOD (`THREE.LOD`, ~25-45 % tris).

```ts
import { setpiece, preloadSetpieces, SETPIECES, setpieceInfo, dockAlong } from '../gfx/setpieces';

await preloadSetpieces(['lighthouse', 'dock', 'fort_wall']);   // GLBs + textures + template build (no hitch later)
const lh = setpiece('lighthouse', { seed: 3, lights: true });  // lights: add its PointLights (else listed only)
island.add(lh); lh.position.set(x, groundY, z);
await lh.userData.ready;                                       // GLB-based pieces fill asynchronously
lh.userData.tick?.(dt, night);                                 // animated bits (beam, ensign); call each frame
const { colliders, walk, lights, fx, points, size, h } = lh.userData;   // same shape as gfx/props PropInfo
```

## API (`index.ts`)
- `setpiece(name, opts?) -> THREE.Group` — instance. `opts: SetpieceOpts`: `seed`, `lod: 0 | 1 | 'auto'`
  (heroes default 'auto'), `lights` (add PointLights), `lit` (night lamps, default true), `shadows`, sizes
  (`h`, `len`, `w`, `d`, `n`), `v` (look variant) + piece-specific keys (below).
- `preloadSetpieces(names?) -> Promise<void>` — loads GLBs, dressing models, textures; builds default templates.
- `setpieceInfo(name, opts?) -> SetpieceInfo` — gameplay data without instancing.
- `SETPIECES[name]` — registry: `desc`, `size` [x, z], `h`, `anchors` (names in `userData.points`), `hero`, `glb`.
- `SETPIECE_NAMES`, type `SetpieceName`.
- `dockAlong(path: Vector3[], opts) -> Group` — 3 m dock sections following a coastline polyline (merged `walk`,
  points `start`/`end`).
- `spMat(opts)`, `texSet(name)`, `glassMat()`, `lampMat(...)` — the material system (mats.ts) for other agents.

`userData`: `colliders: {type:'circle'|'box', x, z, r | w,d, h, rot?}[]`, `walk: {x, z, w, d, rot?, y0, y1?}[]`
(y1 = ramp/stairs top), `lights: {x,y,z,color,intensity,dist,night?}[]`, `fx: {kind,x,y,z}[]`,
`points: Record<string, Vector3>` (local), `size`, `h`, `tris`, `tris1`.

## Pieces (local space; tris LOD0 / LOD1)
| name | what | options | anchors |
|---|---|---|---|
| `lighthouse` | Mercy Rock: limewashed rubble tower, red band, gallery + railing, lantern room, verdigris dome, vane; rotating beam at night (30.4k / 9.5k) | `h` | door stairs spawn lamp gallery top vane |
| `dock` | timber jetty from CC0 pier sections, barnacled piles, bollards, ladder, lamp post, cargo (16.3k) | `len`, `y` deck height | start end moor ladder spawn lamp rope_* |
| `dock_section` | one 3 m module (see `dockAlong`) | `v` 0..2, `end`, `y` | start end |
| `hut` | fisher's hut on stilts: board walls, reed thatch, porch + steps, lantern, nets (17.8k / 7.7k) | `w`, `d`, `h` floor | door porch steps spawn window lamp |
| `giant_rib` | Port Brindle 24 m bone arch + lashed platform + ladder (9.5k) | `h`, `span`, `platform` | base apex rope_0..2 platform ladder |
| `giant_vertebra` | half-sunk vertebra (14.9k / 3.3k) | `scale` | top canal |
| `giant_skull` | half-buried giant skull, hollow sockets (43k / 10.7k) | `scale` | mouth eye_l eye_r crown |
| `rope_bridge` | sagging plank bridge along +Z | `len`, `sag`, `w` | start end |
| `crab_shell_arena` | Clawhold: cracked ribbed carapace ring, claw gate, roped pit, 4 tiers of stands, banners, fire pits (~60k / 20k) | `seed` | center gate spawn pit corner_a corner_b champion seat_* |
| `crab_claw` | giant chela: upright gatepost/monument or lying debris (8.7k) | `lying`, `open`, `scale` | tip |
| `crab_leg` | jointed leg debris (2.3k) | `len` | socket tip |
| `stone_head` | Mossjaw colossal Skyborn bust (CC0 sculpt x18) with carved wings, one snapped; moss, roots (20k / 8.5k) | `scale`, `tilt` | face top spawn wing_l wing_r |
| `skyborn_temple` | Mossjaw feather shrine: plinth, fluted columns w/ feather capitals, frieze, cracked dome, carved feather altar (15k / 3.5k) | `seed` | altar steps spawn oculus |
| `wreck_mast` | listing snapped mast, fallen yard, torn draped sail, shrouds, hull ribs, salvage (7k / 2.7k) | `h` | top yard sail spawn loot |
| `fort_wall` | Bluecoat Watch curtain wall (CC0 modular fort, limewashed) + rampart walk, guns in the embrasures, Admiralty banners; 14 m modules along X, outer face +Z (7.2k per module) | `n` modules, `v` 0 thick / 1 thin, `guns`, `stairs` | walk_l walk_r spawn outside crenel_* (stairs) |
| `fort_tower` | round tower: gun platform, four cannons, waving Admiralty ensign, raised door + timber stair, lanterns (15.9k / 5.7k) | — | door stairs spawn roof flag crenel_* |
| `fort_gate` | gatehouse wall with CC0 castle doors ajar, banners, lanterns (4.3k) | `open` 0..1 | gate outside inside spawn walk |

Fort modules share the kit's grid: a wall module is 14 m long (X) and 8.5 m high; place modules at 14 m pitch,
the gate (7.4 m) and tower (15.7 m dia) by their `size`.

## Files
`core.ts` Build/info types · `geo.ts` geometry kit (surface, lathe, loft, tube, chamferBox, extrude, SDF nets, AO bake)
· `mats.ts` spMat · `parts.ts` doors/surrounds/ropes · `glb.ts` GLB node templates · one file per family
(`lighthouse`, `dock`, `hut`, `bones`, `crab`, `skyborn`, `wreck`, `fort`). Dev viewer: mode `setpieces`
(`#dev=setpieces&piece=fort_tower&night=1`) or `src/gfx/setpieces/lab.html#piece=...` (Q/E cycle, L LOD, Space night,
T turntable; `&glb=fort&nodes=a,b` inspects GLB nodes). Credits: `art/setpieces/CREDITS.md`.
