// Named places on an island (dock, plaza, tavern, stall:<shop>, board, shrine, homes...). Resolution order, so the
// GFX-WORLD layouts can take over without touching LAND: (1) island anchors (anchors.shops[svc], anchors[name] or an
// alias), (2) a placed prop found by name in the island colliders, (3) LAND's fallback layout for that island, which
// also dresses the ground with gfx props (only when the island has no town of its own). Keep fallbacks swappable.
import * as THREE from 'three';
import type { LandWorld } from './world';

export interface Spot { p: THREE.Vector3; face: number; anim?: string; /** behind a counter / inside a prop's collider: the last steps ignore collision */ inside?: boolean }
export interface Site { id: string; pos: THREE.Vector3; face: number; r: number; spots: Spot[]; fallback?: boolean }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ALIAS: Record<string, string[]> = {
  dock: ['dock', 'pier'], plaza: ['square', 'market', 'plaza'], market: ['market', 'square'], tavern: ['tavern', 'inn', 'laughing_rib'], bar: ['bar', 'tavern_bar'],
  board: ['board', 'bounty', 'bounty_board', 'deals', 'harbour_office', 'office'], shrine: ['shrine', 'save'], shipyard: ['shipyard', 'shipwright', 'slip', 'slipway'],
  blackmarket: ['blackmarket', 'black_market', 'underbelly'], checkpoint: ['checkpoint', 'guard', 'gate'], alley: ['alley', 'lane'],
  porch: ['grandpa', 'porch', 'shack'], garden: ['garden'], well: ['well'], spawn: ['spawn'], lighthouse: ['lighthouse'], clearing: ['clearing'],
  'stall:provisions': ['food', 'provisions'], 'stall:weapons': ['weapons', 'smith', 'forge'], 'stall:animals': ['animals', 'menagerie'],
  'stall:tailor': ['tailor', 'toys'], 'stall:curios': ['curios', 'curiosities', 'candy'],
};
const PROP_OF: Record<string, string[]> = { well: ['well'], board: ['bounty_board'], shrine: ['shrine'], signpost: ['signpost'], shipyard: ['slipway'], checkpoint: ['guard_booth'], blackmarket: ['tent'] };

export class Sites {
  map = new Map<string, Site>();
  constructor(readonly world: LandWorld) {}
  get(id: string): Site | null { return this.map.get(id) ?? (id.startsWith('stall:') ? null : null); }
  has(id: string) { return this.map.has(id); }
  set(id: string, pos: THREE.Vector3, face = 0, r = 2, spots: Spot[] = [], fallback = false): Site {
    const s: Site = { id, pos: pos.clone(), face, r, spots, fallback }; s.pos.y = this.world.heightAt(s.pos.x, s.pos.z); this.map.set(id, s); return s;
  }
  /** a random-ish standing point in a site (deterministic per key) */
  pointIn(id: string, key: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const s = this.map.get(id); if (!s) return null;
    if (s.spots.length) { const sp = s.spots[Math.abs(key) % s.spots.length]; return out.copy(sp.p); }
    const a = key * 2.399, d = s.r * Math.sqrt(((key * 7919) % 97) / 97);
    out.set(s.pos.x + Math.cos(a) * d, 0, s.pos.z + Math.sin(a) * d); out.y = this.world.heightAt(out.x, out.z);
    return out;
  }
  /** resolve a name against island anchors (shops / name / aliases) or a placed prop */
  fromIsland(id: string): THREE.Vector3 | null {
    const A = this.world.island.anchors as unknown as Record<string, unknown> & { shops?: Record<string, THREE.Vector3> };
    for (const n of ALIAS[id] ?? [id]) {
      const s = A.shops?.[n]; if (s instanceof THREE.Vector3) return s;
      const a = A[n]; if (a instanceof THREE.Vector3) return a;
    }
    for (const pn of PROP_OF[id] ?? []) { const c = this.world.island.colliders.find((k) => k.prop === pn); if (c) return V(c.x, 0, c.z); }
    return null;
  }
}

/** face from a to b (yaw) */
export const yawTo = (a: THREE.Vector3, b: THREE.Vector3) => Math.atan2(b.x - a.x, b.z - a.z);

// ------------------------------------------------------------------------------------------------ per island
export function buildSites(world: LandWorld, island: string): Sites {
  const S = new Sites(world); const A = world.island.anchors;
  const spawn = A.spawn ?? V(0, 0, 0), dock = A.dock ?? spawn;
  S.set('spawn', spawn, Math.PI, 2); S.set('dock', dock, yawTo(dock, spawn), 1.5);
  if (island === 'mercy_rock') mercy(S);
  else if (island === 'port_brindle') brindle(S);
  else generic(S);
  return S;
}

function mercy(S: Sites) {
  const w = S.world;
  for (const id of ['porch', 'garden', 'shrine', 'lighthouse', 'clearing', 'well', 'signpost']) {
    const p = S.fromIsland(id); if (p) S.set(id, p, 0, id === 'garden' ? 3 : 1.5);
  }
  const porch = S.get('porch');
  if (porch) {
    porch.face = yawTo(porch.pos, S.get('dock')!.pos);
    // Grandpa's porch seat: a stool under him (dressing) so his sit reads
    const seat = porch.pos.clone(); seat.y = w.heightAt(seat.x, seat.z);
    const d = w.dress('stool', seat.x - Math.sin(porch.face) * 0.35, seat.z - Math.cos(porch.face) * 0.35, porch.face, { seed: 3 }, seat.y);
    for (const c of d.colliders) c.h = 0.1; // sits under him; don't shove him off it
  }
  if (!S.has('shrine')) S.set('shrine', S.get('spawn')!.pos.clone().add(V(-6, 0, -20)), 0, 1.5, [], true);
}

function generic(S: Sites) {
  const w = S.world;
  for (const id of ['shrine', 'plaza', 'tavern', 'board', 'well', 'arena', 'dens']) { const p = S.fromIsland(id); if (p) S.set(id, p, 0, 2); }
  const def = w.island.def;
  if (def.saveZone && !S.has('shrine')) { // a save shrine near the landing (fallback)
    const sp = S.get('spawn')!.pos; const p = w.freeSpot(sp.x + 7, sp.z - 6, 2.4, 12);
    const d = w.dress('shrine', p.x, p.z, yawTo(p, sp), { v: def.biome === 'ruins' ? 1 : 0 });
    S.set('shrine', d.points.use ?? p, yawTo(p, sp), 1.5, [], true);
  }
}

// ------------------------------------------------------------------------------------------------ Port Brindle fallback
// The harbour town LAND needs for gameplay, dressed with GFX-WORLD props on the generic islet until the ribcage town
// (GFX-WORLD round 3) lands with anchors. Laid out north of the pier: promenade, market square, the Laughing Rib with
// its terrace, the slip, the Underbelly tent, houses.
function brindle(S: Sites) {
  const w = S.world;
  const need = ['plaza', 'tavern', 'board', 'shrine', 'stall:provisions', 'stall:weapons', 'stall:animals', 'stall:tailor', 'stall:curios', 'shipyard', 'blackmarket', 'checkpoint', 'bar', 'alley'];
  const found = need.filter((id) => { const p = S.fromIsland(id); if (p) S.set(id, p, yawTo(p, S.get('spawn')!.pos), 2.5); return !!p; });
  const own = found.length >= 6; // the island has a town of its own: only fill the gaps, no dressing
  const sp = S.get('spawn')!.pos; const ox = sp.x, oz = sp.z - 69; // layout origin: spawn at (0, 69)
  const P = (x: number, z: number) => V(ox + x, 0, oz + z);
  const put = (name: string, x: number, z: number, ry: number, o: Record<string, unknown> = {}, r = 1.4) => { const q = w.freeSpot(ox + x, oz + z, r, 6); return w.dress(name, q.x, q.z, ry, o); };
  const plaza = P(0, 47);
  if (!S.has('plaza')) S.set('plaza', plaza, Math.PI, 6.5, [], true);
  const pc = S.get('plaza')!.pos;
  if (own) { ownTown(S); for (const id of need) if (!S.has(id)) S.set(id, pc.clone(), 0, 3, [], true); homes(S, houseDoors(S)); return; }

  // ---- promenade: checkpoint, harbour office board, shrine, lanterns, crates
  const booth = put('guard_booth', -6.5, 63.5, 0, { seed: 4 }, 1.6);
  S.set('checkpoint', booth.obj.position.clone().add(V(1.6, 0, 1.6)), 0, 1, [], true);
  const board = put('bounty_board', 6.5, 62.5, 0.15, { seed: 2 }, 1.4);
  const bp = board.obj.position; S.set('board', V(bp.x + 0.3, 0, bp.z + 1.6), Math.PI, 1, [{ p: V(bp.x + 1.9, w.heightAt(bp.x + 1.9, bp.z + 0.9), bp.z + 0.9), face: -0.5 }], true);
  const shr = put('shrine', -14, 58.5, 0.45, { v: 0, seed: 9 }, 2.4);
  S.set('shrine', shr.points.use ?? shr.obj.position.clone(), 0.45, 1.5, [], true);
  const posts: THREE.Vector3[] = [];
  for (const [x, z] of [[-11, 65], [11, 65], [0, 57], [-12, 52.5], [12, 52.5], [-12, 41], [12, 41], [0, 34.5]]) posts.push(put('lantern', x, z, 0, { post: true, lit: true }, 0.5).obj.position);
  const string = (a: THREE.Vector3, b: THREE.Vector3, seed: number) => { const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); const d = w.dress('bunting', a.x, a.z, Math.atan2(-dz, dx), { len: L, sag: L * 0.06, seed }, Math.min(a.y, b.y) + 2.35); for (const c of d.colliders) c.h = 0; };
  put('crate_stack', 3.2, 66.5, 0.3, { seed: 3 }, 1.2); put('barrel', -2.8, 66.8, 0, {}, 0.6); put('barrel', -3.6, 67.4, 0, { seed: 2 }, 0.6); put('rope_coil', 2.2, 67.8, 0, {}, 0.6);

  // ---- market square: five stalls around a well
  put('well', 0, 47, 0.3, {}, 1.2);
  const stall = (id: string, svc: string, sign: string, x: number, z: number, awning?: string) => {
    const ry = Math.atan2(plaza.x - (ox + x), plaza.z - (oz + z)); // front (+Z) faces the well
    const d = put('market_stall', x, z, ry, { service: svc, sign, seed: x * 7 + z, awning }, 2.0);
    const shop = d.points.shop ?? d.obj.position.clone();
    const back = d.obj.position.clone().add(V(-Math.sin(ry) * 0.25, 0, -Math.cos(ry) * 0.25)); back.y = w.heightAt(back.x, back.z);
    S.set('stall:' + id, shop, ry + Math.PI, 1.0, [{ p: back, face: ry }], true);
  };
  stall('provisions', 'food', 'sign_food', -8.5, 48.5, 'awningGreen');
  stall('weapons', 'weapons', 'sign_weapons', 8.5, 48.5, 'awningRed');
  stall('animals', 'animals', 'sign_animals', -6.5, 40.5, 'awningGold');
  stall('tailor', 'toys', 'sign_toys', 6.5, 40.5, 'awningBlue');
  put('forge', 12.5, 50.5, -Math.PI / 2, {}, 1.8); put('weapon_rack', 11.2, 46, -1.2, {}, 0.8);
  put('cage', -10.5, 39, 0.6, {}, 0.9); put('hay_bale', -9.6, 42.6, 0.2, {}, 0.8); put('trough', -11.5, 43.5, 1.2, {}, 1.0);
  // Pike's curiosities: a tent with a cluttered table
  const tent = put('tent', 0, 38.5, 0, { seed: 5 }, 2.2);
  const tp = tent.obj.position; const table = w.dress('table', tp.x, tp.z + 1.9, 0, {});
  const ty = table.obj.position.y + 0.78;
  for (const [m, dx, dz, s] of [['books', -0.45, -0.1, 0.9], ['compass', 0.1, 0.12, 1], ['magnifier', 0.45, -0.05, 1], ['candleholders', -0.05, -0.22, 0.8]] as const) { const o = w.dress(m, tp.x + dx, tp.z + 1.9 + dz, (dx + dz) * 3, { scale: s }, ty); for (const c of o.colliders) c.h = 0; }
  S.set('stall:curios', V(tp.x, 0, tp.z + 3.1), Math.PI, 1, [{ p: V(tp.x + 0.2, w.heightAt(tp.x, tp.z + 1.0), tp.z + 1.0), face: 0 }], true);
  string(posts[3], posts[4], 2); string(posts[5], posts[7], 5); string(posts[7], posts[6], 7); string(posts[0], posts[2], 3); string(posts[2], posts[1], 4);

  // ---- the Laughing Rib: a two-storey inn facing the square, a terrace of tables, a bar counter
  const inn = put('house', -21, 46, Math.PI / 2, { w: 7.5, d: 6, floors: 2, sign: 'sign_tavern', awning: 'awningRed', lit: true, seed: 41, chimney: true, balcony: true, roof: 'gable' }, 4.6);
  const door = inn.points.door ?? inn.obj.position.clone().add(V(4, 0, 0));
  const bar = put('market_stall', -15.5, 52.5, Math.PI / 2 + 0.2, { service: 'restaurant', sign: 'sign_tavern', seed: 11, awning: 'awningRed' }, 2.0);
  const barShop = bar.points.shop ?? bar.obj.position.clone();
  const barBack = bar.obj.position.clone().add(V(-Math.sin(Math.PI / 2 + 0.2) * 0.25, 0, -Math.cos(Math.PI / 2 + 0.2) * 0.25));
  S.set('bar', barShop, -Math.PI / 2, 1, [{ p: barBack, face: Math.PI / 2 + 0.2 }], true);
  const seats: Spot[] = [];
  for (const [x, z, ry] of [[-14, 44, 0.3], [-13.5, 39.5, -0.2], [-16.5, 41.5, 0.9]] as const) {
    const t = put('table', x, z, ry, { v: 1 }, 1.4); const tq = t.obj.position;
    for (let i = 0; i < 3; i++) { const a = ry + i * 2.1; const sx = tq.x + Math.sin(a) * 1.05, sz = tq.z + Math.cos(a) * 1.05; const st = w.dress('stool', sx, sz, a, { seed: i }); for (const c of st.colliders) c.h = 0.1; seats.push({ p: st.obj.position.clone(), face: a + Math.PI, anim: 'sit_idle' }); }
  }
  put('barrel', -17.6, 49.5, 0, { seed: 7 }, 0.6); put('barrel', -18.2, 50.4, 0, { seed: 8 }, 0.6); put('crate', -17.8, 37, 0.4, {}, 0.7);
  S.set('tavern', door, Math.PI / 2, 4, seats, true);
  S.set('alley', P(-22, 55.5), Math.PI / 2, 1.5, [{ p: P(-21.5, 55), face: 1.2 }, { p: P(-23, 54), face: 1.0 }, { p: P(-22.5, 56.8), face: 1.6 }, { p: P(-20.6, 56.2), face: 1.3 }], true);
  S.get('alley')!.spots.forEach((s) => { s.p.y = w.heightAt(s.p.x, s.p.z); });
  put('laundry', -27, 52, 0.4, { len: 6, seed: 3 }, 0.6); put('crate_stack', -24.5, 57, 0.8, { seed: 6 }, 1.2);

  // ---- Keelhook's slip by the shore, the Underbelly tent in the dunes
  const slip = put('slipway', 21, 60, -0.5, { seed: 2 }, 3.5);
  S.set('shipyard', slip.obj.position.clone().add(V(-2.6, 0, 2.4)), -0.5 + Math.PI, 1.5, [{ p: slip.obj.position.clone().add(V(-2.2, 0, 1.4)), face: -0.5 - 0.8, anim: 'repair' }], true);
  S.get('shipyard')!.spots.forEach((s) => { s.p.y = w.heightAt(s.p.x, s.p.z); });
  put('crane', 26.5, 63.5, -0.9, {}, 1.5); put('crate_stack', 17, 56.5, 0.4, { seed: 9 }, 1.2);
  const bm = put('tent', -28, 35, 0.7, { seed: 13 }, 2.4);
  S.set('blackmarket', bm.obj.position.clone().add(V(Math.sin(0.7) * 2.4, 0, Math.cos(0.7) * 2.4)), 0.7 + Math.PI, 1, [{ p: bm.obj.position.clone().add(V(Math.sin(0.7) * 1.1, 0, Math.cos(0.7) * 1.1)), face: 0.7 }], true);
  S.get('blackmarket')!.spots.forEach((s) => { s.p.y = w.heightAt(s.p.x, s.p.z); });
  put('lantern', -25, 37.5, 0, { post: true, lit: true }, 0.5); put('crate', -30, 37.5, 0.3, {}, 0.7); put('chest', -29, 36.5, 0.9, {}, 0.6);

  // ---- houses round the edge (homes / offstage)
  const doors: THREE.Vector3[] = [];
  for (const [x, z, ry, sd] of [[-31, 26, 0.5, 3], [-13, 27, 0.15, 5], [11, 26, -0.25, 6], [25, 32, -0.7, 8], [31, 45, -1.3, 10], [-33, 47, 1.25, 12]] as const) {
    const hz = put('house', x, z, ry, { seed: sd, lit: true }, 3.2); doors.push(hz.points.door ?? hz.obj.position.clone());
  }
  homes(S, doors);
}
function homes(S: Sites, doors: THREE.Vector3[]) {
  const w = S.world;
  if (!S.has('homes')) {
    const ds = doors.length ? doors : [S.get('plaza')!.pos.clone().add(V(-14, 0, -14)), S.get('plaza')!.pos.clone().add(V(14, 0, -14))];
    S.set('homes', ds[0], 0, 1, ds.map((p) => ({ p: p.clone().setY(w.heightAt(p.x, p.z)), face: 0 })), true);
  }
  if (!S.has('offstage')) S.set('offstage', S.get('homes')!.spots[0]?.p ?? S.get('plaza')!.pos, 0, 0.5, S.get('homes')!.spots, true);
}

// ------------------------------------------------------------------------------------------------ on a GFX-WORLD town
// The island has its own town (anchors.shops + named anchors): work out where people stand from the props around each
// anchor (stall counters, house doors, the board, the tavern's front), add tables on the tavern's square, find the
// lane beside the tavern for the Brine Boys, and use the house doors as homes.
type Col = import('../gfx/island').WorldCollider;
const front = (c: Col) => V(Math.sin(c.rot ?? 0), 0, Math.cos(c.rot ?? 0));
const right = (c: Col) => V(Math.cos(c.rot ?? 0), 0, -Math.sin(c.rot ?? 0));
function nearestCol(S: Sites, p: THREE.Vector3, props: string[], maxD = 4): Col | null {
  let best: Col | null = null, bd = maxD;
  for (const c of S.world.island.colliders) { if (!c.prop || !props.includes(c.prop)) continue; const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; best = c; } }
  return best;
}
const ground = (S: Sites, p: THREE.Vector3) => { p.y = S.world.heightAt(p.x, p.z); return p; };
function ownTown(S: Sites) {
  const w = S.world;
  // keepers: behind stall counters, in shop doorways, at the tent flap
  for (const id of ['stall:provisions', 'stall:weapons', 'stall:animals', 'stall:tailor', 'stall:curios', 'blackmarket']) {
    const s = S.get(id); if (!s) continue; const a = s.pos.clone();
    const stall = nearestCol(S, a, ['market_stall'], 3);
    if (stall) {
      const into = V(stall.x - a.x, 0, stall.z - a.z).normalize();
      const k = ground(S, V(stall.x + into.x * 0.35, 0, stall.z + into.z * 0.35));
      S.set(id, a, Math.atan2(into.x, into.z), 1.2, [{ p: k, face: Math.atan2(-into.x, -into.z), inside: true }]);
      continue;
    }
    const door = nearestCol(S, a, ['house', 'tent', 'warehouse'], 9);
    const out = door ? V(a.x - door.x, 0, a.z - door.z).normalize() : V(0, 0, 1);
    const k = ground(S, a.clone().addScaledVector(out, 0.25));
    S.set(id, ground(S, a.clone().addScaledVector(out, 1.9)), Math.atan2(-out.x, -out.z), 1.4, [{ p: k, face: Math.atan2(out.x, out.z) }]);
  }
  marketLife(S);
  // the harbourmaster beside the notices
  const bs = S.get('board');
  if (bs) {
    const b = nearestCol(S, bs.pos, ['bounty_board'], 3);
    if (b) { const f = front(b), r = right(b); const k = w.freeSpot(b.x + f.x * 0.9 + r.x * 2.0, b.z + f.z * 0.9 + r.z * 2.0, 0.4, 2); S.set('board', bs.pos, Math.atan2(-f.x, -f.z), 1.2, [{ p: k, face: Math.atan2(f.x, f.z) - 0.4 }]); }
  }
  const cp = S.get('checkpoint'); const dk = S.get('dock');
  if (cp && dk) { cp.spots = [{ p: ground(S, cp.pos.clone()), face: yawTo(cp.pos, dk.pos) }]; }
  // the tavern: the landlady fills the doorway, tables out front, a lane beside it
  const tv = S.get('tavern');
  const house = tv && nearestCol(S, tv.pos, ['house'], 9);
  if (tv && house) {
    const door = tv.pos.clone(); const f = front(house), r = right(house); const hw = (house.w ?? 8) / 2, hd = (house.d ?? 8) / 2;
    const fo = f.dot(V(door.x - house.x, 0, door.z - house.z)) >= 0 ? f : f.clone().negate();
    S.set('bar', ground(S, door.clone().addScaledVector(fo, 1.7)), Math.atan2(-fo.x, -fo.z), 1, [{ p: ground(S, door.clone().addScaledVector(fo, 0.15)), face: Math.atan2(fo.x, fo.z) }]);
    // seats: stools already there + two tables of our own on the square in front
    const seats: Spot[] = [];
    const centre = door.clone().addScaledVector(fo, 4.2);
    for (const side of [-1, 1]) {
      const q = w.freeSpot(centre.x + r.x * side * 3.4, centre.z + r.z * side * 3.4, 1.5, 2.5);
      if (Math.hypot(q.x - centre.x, q.z - centre.z) > 6) continue;
      const t = w.dress('table', q.x, q.z, side * 0.4, { v: 1 });
      for (let i = 0; i < 3; i++) { const a = side * 0.4 + i * 2.1; const sx = q.x + Math.sin(a) * 1.05, sz = q.z + Math.cos(a) * 1.05; if (!w.free(sx, sz, 0.2)) continue; const st = w.dress('stool', sx, sz, a, { seed: i + (side > 0 ? 3 : 0) }); for (const c of st.colliders) c.h = 0.1; seats.push({ p: st.obj.position.clone(), face: a + Math.PI, anim: 'sit_idle' }); }
      void t;
    }
    for (const c of S.world.island.colliders) if (c.prop === 'stool' && Math.hypot(c.x - door.x, c.z - door.z) < 9) { const tb = nearestCol(S, V(c.x, 0, c.z), ['table'], 2); seats.push({ p: ground(S, V(c.x, 0, c.z)), face: tb ? Math.atan2(tb.x - c.x, tb.z - c.z) : Math.atan2(-fo.x, -fo.z), anim: 'sit_idle' }); }
    S.set('tavern', centre, Math.atan2(-fo.x, -fo.z), 3.2, seats);
    // the lane: past the tavern's side wall, near its front corner, whichever side is open
    if (!S.has('alley')) for (const side of [1, -1]) {
      const p = V(house.x, 0, house.z).addScaledVector(r, side * (hw + 2.3)).addScaledVector(fo, hd - 1.6);
      if (!w.walkable(p.x, p.z) || !w.free(p.x, p.z, 0.8)) continue;
      const spots: Spot[] = [];
      for (const [a, b2] of [[0.6, 0.4], [-0.7, 0.9], [0.2, -1.1], [-0.4, -0.2]]) { const q = w.freeSpot(p.x + r.x * side * a + fo.x * b2, p.z + r.z * side * a + fo.z * b2, 0.4, 1.5); spots.push({ p: q, face: Math.atan2(fo.x, fo.z) }); }
      S.set('alley', p, Math.atan2(fo.x, fo.z), 1.5, spots);
      break;
    }
  }
  // the shipwright works on the hull hauled up the slip
  const sy = S.get('shipyard');
  if (sy) { const hull = nearestCol(S, sy.pos, ['hull'], 16); if (hull) { const to = V(sy.pos.x - hull.x, 0, sy.pos.z - hull.z).normalize(); const k = w.freeSpot(hull.x + to.x * ((hull.w ?? 3) / 2 + 0.9), hull.z + to.z * ((hull.w ?? 3) / 2 + 0.9), 0.4, 3); sy.spots = [{ p: k, face: Math.atan2(-to.x, -to.z), anim: 'repair' }]; } }
}
/** front doors of the town's houses that are not shops (homes / where people go at night) */
function houseDoors(S: Sites): THREE.Vector3[] {
  const shops = Object.values((S.world.island.anchors.shops ?? {}) as Record<string, THREE.Vector3>);
  const out: THREE.Vector3[] = [];
  for (const c of S.world.island.colliders) {
    if (c.prop !== 'house') continue;
    const f = front(c); const p = V(c.x + f.x * ((c.d ?? 6) / 2 + 0.55), 0, c.z + f.z * ((c.d ?? 6) / 2 + 0.55));
    if (shops.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3)) continue;
    if (!S.world.walkable(p.x, p.z)) continue;
    out.push(ground(S, p));
  }
  return out;
}

/** The square on a GFX-WORLD town: shoppers browse at the stalls (customer side), knots of two or three gossip around
 *  the square, so the crowd spreads out instead of piling on the well. Plus a little market clutter by the stalls. */
function marketLife(S: Sites) {
  const w = S.world; const pl = S.get('plaza'); if (!pl) return;
  const c0 = pl.pos; const spots: Spot[] = []; const shops = ['stall:provisions', 'stall:weapons', 'stall:animals', 'stall:tailor', 'stall:curios'].map((id) => S.get(id)).filter(Boolean) as Site[];
  const stalls = w.island.colliders.filter((c) => c.prop === 'market_stall' && Math.hypot(c.x - c0.x, c.z - c0.z) < 26);
  let k = 0;
  for (const c of stalls) {
    // customer side: toward the shop anchor if one sits by this stall, else the stall's front
    const shop = shops.find((s) => Math.hypot(s.pos.x - c.x, s.pos.z - c.z) < 3.2);
    let f = front(c); if (shop) { const d = V(shop.pos.x - c.x, 0, shop.pos.z - c.z); if (d.lengthSq() > 0.01) f = d.normalize(); }
    const r = V(f.z, 0, -f.x); const half = (c.type === 'box' ? Math.max(c.w ?? 2, c.d ?? 2) : (c.r ?? 1) * 2) / 2;
    for (const side of [-0.7, 0.8]) {
      const x = c.x + f.x * (half + 0.9) + r.x * side, z = c.z + f.z * (half + 0.9) + r.z * side;
      if (!w.walkable(x, z) || !w.free(x, z, 0.35)) continue;
      spots.push({ p: ground(S, V(x, 0, z)), face: Math.atan2(-f.x, -f.z) + side * 0.25 });
    }
    // clutter: a sack, a basket-bucket or a crate tucked at the stall's back corners (seeded, not on the customer side)
    for (const sd of [-1, 1]) {
      const h = Math.abs(Math.sin(c.x * 12.9 + c.z * 78.2 + sd * 3.1)) % 1; if (h < 0.35) continue;
      const x = c.x - f.x * (half + 0.45) + r.x * sd * (half * 0.8), z = c.z - f.z * (half + 0.45) + r.z * sd * (half * 0.8);
      if (!w.free(x, z, 0.45) || !w.walkable(x, z)) continue;
      w.dress(h > 0.8 ? 'crate' : h > 0.6 ? 'sack' : 'barrel', x, z, h * 6.28, { seed: ++k });
    }
  }
  // gossip knots: three spots facing a shared middle, on free ground around the square
  for (let g = 0; g < 4; g++) {
    const a = g * 1.9 + 0.6, R = 4.5 + (g % 2) * 2.5;
    const m = w.freeSpot(c0.x + Math.sin(a) * R, c0.z + Math.cos(a) * R, 1.3, 3);
    if (Math.hypot(m.x - c0.x, m.z - c0.z) > 11 || !w.walkable(m.x, m.z)) continue;
    for (let i = 0; i < (g % 2 ? 2 : 3); i++) {
      const b = a + i * (Math.PI * 2 / (g % 2 ? 2 : 3)); const x = m.x + Math.sin(b) * 0.8, z = m.z + Math.cos(b) * 0.8;
      if (w.free(x, z, 0.3)) spots.push({ p: ground(S, V(x, 0, z)), face: b + Math.PI });
    }
  }
  if (spots.length >= 4) { pl.spots = spots; pl.r = Math.max(pl.r, 8); }
  // market edge: goods piled against walls and stalls around the square (only where something already stands close by,
  // so the lanes stay open)
  const KITS: [string, Record<string, unknown>][][] = [
    [['crate_stack', {}], ['sack', {}], ['barrel', {}]], [['net', {}], ['rope_coil', {}], ['bucket', {}]], [['hay_bale', {}], ['sack', {}]],
    [['barrel', {}], ['barrel', {}], ['crate', {}]], [['bench', {}], ['bucket', {}]], [['crate', {}], ['sack', {}], ['sack', {}]],
  ];
  let placed = 0;
  for (let i = 0; i < 40 && placed < 7; i++) {
    const a = i * 2.399, R = 8 + (i % 5) * 1.3; const x = c0.x + Math.sin(a) * R, z = c0.z + Math.cos(a) * R;
    if (!w.walkable(x, z) || !w.free(x, z, 0.9) || w.free(x, z, 2.4) || w.onWalk(x, z)) continue;
    if (spots.some((sp) => Math.hypot(sp.p.x - x, sp.p.z - z) < 2.2)) continue;
    const kit = KITS[placed % KITS.length]; let j = 0;
    for (const [name, o] of kit) {
      const b = a + j * 1.7; const px = x + Math.sin(b) * (j ? 0.75 : 0), pz = z + Math.cos(b) * (j ? 0.75 : 0); j++;
      if (j > 1 && !w.free(px, pz, 0.35)) continue;
      w.dress(name, px, pz, a + j, { ...o, seed: 40 + placed * 7 + j });
    }
    placed++;
  }
}
