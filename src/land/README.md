# src/land — islands on foot (mode `'island'`)

`src/scenes/island.mode.ts` (MODE_ID `'island'`) walks the captain, crew and Dumpling around an island built by GFX-WORLD
(`buildIsland`), with townsfolk on routines, shops, the deals board, tavern recruits, the Ledger save shrine and street fights
on the same ground (combat `Battle` with an island arena). Content lives in `src/data/{town,shops,economy,deals}.ts`.

```ts
modes.go('island', { id: 'port_brindle', at?: 'dock' /* site id */, t?: 21 /* hour */, w?: 'rain' }, { transition: 'paper' });
// dev: #dev=island&id=port_brindle   #dev=island&id=mercy_rock&t=21&at=porch   (&cover=0 skips the ground cover)
// dev console: globalThis.__land = the live IslandMode (LandCtx) in DEV builds
```
Leaving: the dock prompt ("Back aboard …") restores the sea `G.location` and calls `modes.go('sail')`.
On enter `G.location = { kind: 'island', island, fromSea }`; time runs at `SEA.hoursPerSec` (shared with the sea clock).

## Modules (all implement against `LandCtx`, `ctx.ts`, which the mode itself implements)
| file | API | purpose |
|---|---|---|
| world.ts | `new LandWorld(id)`; `heightAt/standY/walkable/onWalk/free/freeSpot/move(p,dx,dz,r)`, `dress(prop,x,z,ry)`, `reassert()` | island + ocean + sky + lamps, collision on island colliders + LAND dressings |
| sites.ts | `buildSites(world, island): Sites`; `sites.get(id)` → `{pos, face, r, spots[{p,face,anim,inside}]}` | named places. Order: island anchors → props by name → LAND fallback layout (only if the island has no town). On GFX-WORLD towns `ownTown()` derives keeper / seat / bar / alley spots from the placed props |
| actor.ts | `new Actor(opts)`; `place/walk(path,onArrive,ghostLast)/drive/face/play/say/setState/expression` | one walker (HumanRig character or creature); `root.userData.grassPush = true`; `engaged` while in a two-shot; ghosted last leg for inside spots |
| party.ts | `ctx.party.captain`, `followers`, `sync(snap, from?)`, `teleport`, `walkTo`, `rebuildCaptain()` | captain + crew + companions following in formation |
| npcs.ts | `ctx.town.byId(id)`, `spawnRecruits()`, `drop(n)` | townsfolk + crowd from `NPCS_ON(island)` / `CROWDS`, routines (`RoutineStep` by hour), barks, one nav path per frame |
| interact.ts | `ctx.interact.add({id, at, r, h?, label, action?, run})` | nearest-in-front interactable; prompt = UI kit `worldLabel(kind:'prompt')`; E / pad X |
| talk.ts | `talkTo(ctx, npc)`, `cond('day&flag:x&gold>=50')`, `witChance(dc)` | two-shot conversations, topic menus, gifts, payments, wit checks, external acts (`shop:`, `deals`, `recruit`, `save`, `sail`, `fight:`, `rest:h:price`, `wit:`) |
| shop.ts | `openShop(ctx, shopId)` | counter ledger: buy/sell 1 or 5, services (repair, sails, parts, supplies, looks, rounds, animals, flags), haggle |
| haggle.ts | `openHaggle(ctx, shop, keeper)` | personality check: tactics vs keeper likes/hates, patience pips, discount clamp -15..+35 % |
| board.ts | `openBoard(ctx)` | deals board (deliver, bounty, smuggle (night only), escort); sign → `acceptDeal` |
| tavern.ts | `openRecruits(ctx, only?)`, `recruitTalk`, `hireCost(t)`, `crewRoom()` | recruits from `CREW_POOL` on wanted-poster cards (dream, fear, stats, price); bunks cap from ship particulars |
| saveboard.ts | `openSaveBoard(ctx)` | the Ledger: `save.makePoster(label, zone, thumb)` + list of pages |
| fight.ts | `streetFight(ctx, hooks, leader, {npc, banner})` | battle on the spot (`FOE_GANGS`), win/lose/retreat consequences |
| content.ts | `setupContent(ctx)` → tick | dock, Ledger, board; Mercy turnips / well / plaque / signpost; Brindle toll (Knuckles), training hall |
| cover.ts | `groundCover(world, island, avoid?)` | soft terrain carpeted per 16 m cell (THREE.LOD: near = celGrass 8-blade tufts + grove `celFlowers` + Grove ferns/bushes along walls + pebbles/shells; mid = light tufts + flowers; none past 44 m). ~120k tris/frame at Mercy porch |
| hud.ts | `new LandHud(island, areaOf)`; `title(name, sub)`, `show`, `update` | island plate + clock, resources, contracts, control hints |
| state.ts | `land()`, `advanceHours`, `todayFlag`, `boardOffers/acceptDeal/openDeals`, `arriveAt`, `beatTarget`, `knockOut/isKO`, `recruitsToday`, `met` | LAND's persistent slice (in `G.flags.__land`, JSON) |
| camera.ts | `LandCamera` (BattleCamera family): `frameOn(yaw,pitch,dist)`, `frameOff()` | 3/4 follow cam + conversation framing |
| land.css | — | layout of LAND panels on top of the UI kit skins |

## Data
- `data/town.ts`: `NPCS` (routines, barks, topics, haggle profile, gifts), `LANDS[island]` (yaw, music, ambience, save site, areas),
  `CROWDS`, `TOWN_BARKS`, `PARTY_BARKS`, `TOWN_FOES`, `FOE_GANGS`, `WIT`.
- `data/shops.ts`: `SHOPS` (stock, services, hours, markup, skin), `SHOP_IDS_ON`, `HIRE_BASE/HIRE_RACE`, `isOpen`.
- `data/economy.ts`: `MARKETS` per island, `buyPrice/sellPrice(item, {island, day, sat, haggle})`, `drift`, `priceWord`, `haggleRoll`.
- `data/deals.ts`: `DEALS` templates (`kind`, `from`, `to`, `cargo`, `target`, `reward`, `fail`), `BOARD_SIZE`.

## Contracts with other agents
- Inventory: blueprint parts bought at the shipwright are stacks `part:<partId>` in `G.inventory` (item defs registered at load).
- Deals: `land().deals[id]` (`tpl`, `due`, `state`); deliver/escort/smuggle settle in `arriveAt(island)` on landing.
- Anchors read from GFX-WORLD: `anchors.shops[svc]`, `anchors.{dock,square,market,tavern,bar,bounty,shrine,...}`; missing ones fall back.
