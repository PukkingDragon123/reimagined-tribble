// Ship AI: helmsmen that respect the wind (tack round the no-go zone), feel for the bottom, keep clear of other hulls,
// and captains that fight with their broadsides (present a loaded side, lead the target, ripple fire), run, follow
// trade lanes, keep station in the player's fleet, or scout ahead.
import * as THREE from 'three';
import { clamp, wrapPi } from '../core/util';
import { ISLAND } from '../data/islands';
import { SEA } from '../data/sea';
import type { Ocean } from '../gfx/ocean';
import { Gunnery } from './cannons';
import type { Vessel, Side } from './vessel';

export type AiMode = 'lane' | 'intercept' | 'hunt' | 'flee' | 'struck' | 'leave' | 'escort' | 'hold' | 'scout' | 'drift' | 'wait';
export interface Ai {
  mode: AiMode;
  target: Vessel | null;
  lane: string[]; laneI: number;
  wp: THREE.Vector3;
  /** formation slot index (fleet) */
  slot: number;
  /** hysteresis: which tack she holds round the no-go zone (+1 / -1 / 0 none) */
  tack: number; tackT: number;
  t: number;
  /** may fire */
  guns: boolean;
}

const _v = new THREE.Vector3();

export function newAi(mode: AiMode, o: Partial<Ai> = {}): Ai {
  return { mode, target: null, lane: [], laneI: 0, wp: new THREE.Vector3(), slot: 0, tack: 0, tackT: 0, t: 0, guns: true, ...o };
}

/** the yaw the wind comes from */
function windFrom(w: THREE.Vector2) { return Math.atan2(-w.x, -w.y); }

/** steer for a desired heading, tacking round the wind's no-go cone; feel for shoals ahead */
export function helmFor(v: Vessel, ai: Ai, desired: number, wind: THREE.Vector2, ocean: Ocean, dt: number) {
  const from = windFrom(wind);
  const noGo = v.hull.noGo + 0.14;
  let d = desired;
  const off = wrapPi(d - from);
  ai.tackT -= dt;
  if (Math.abs(off) < noGo) {
    if (!ai.tack || ai.tackT <= 0) { ai.tack = off >= 0 ? 1 : -1; ai.tackT = 12 + Math.random() * 8; }
    d = from + ai.tack * noGo;
  } else if (ai.tackT <= 0) ai.tack = 0;
  // shoal avoidance: three feelers ahead
  const look = 18 + Math.abs(v.u) * 3.5 + v.length;
  const need = v.draft + 2;
  const probe = (a: number) => { const y = v.heading + a; return ocean.depthAt(v.pos.x + Math.sin(y) * look, v.pos.z + Math.cos(y) * look); };
  const c = probe(0);
  if (c < need) {
    const l = probe(0.6), r = probe(-0.6);
    d = v.heading + (l > r ? 0.9 : -0.9);
  }
  const err = wrapPi(d - v.heading);
  v.helmIn = clamp(err * 2.4 - v.r * 2, -1, 1);
}

/** fire whichever loaded broadside bears on the target */
export function gunsAt(v: Vessel, T: Vessel, gun: Gunnery) {
  if (!T.alive || v.struck) return;
  const dx = T.pos.x - v.pos.x, dz = T.pos.z - v.pos.z, d = Math.hypot(dx, dz);
  if (d > SEA.gun.range * 0.95 || d < 12) return;
  const b = Math.atan2(dx, dz);
  for (const s of [1, -1] as Side[]) {
    if (!gun.canFire(v, s)) continue;
    const off = wrapPi(b - (v.heading + s * Math.PI / 2));
    if (Math.abs(off) > SEA.gun.arc * 0.8) continue;
    // lead: where she will be when the shot arrives
    let e = Gunnery.elevFor(d);
    const tf = Gunnery.timeFor(d, e);
    const ax = T.pos.x + T.vel.x * tf, az = T.pos.z + T.vel.z * tf;
    const dd = Math.hypot(ax - v.pos.x, az - v.pos.z);
    e = Gunnery.elevFor(dd);
    const yaw = Math.atan2(ax - v.pos.x, az - v.pos.z);
    const err = SEA.gun.aiError * (v.def?.aim ?? 1) * (0.6 + dd / 160);
    gun.fire(v, s, yaw + (Math.random() - 0.5) * err, e + (Math.random() - 0.5) * err * 0.5, { err: err * 0.3, dmg: SEA.gun.aiDamage });
  }
}

/** one think + steer step for an NPC (or fleet) ship */
export function think(v: Vessel, ai: Ai, ctx: { dt: number; wind: THREE.Vector2; ocean: Ocean; gun: Gunnery; player: Vessel; ships: Vessel[] }) {
  const { dt, wind, ocean, gun, player } = ctx;
  ai.t += dt;
  if (!v.alive) return;
  if (v.struck && ai.mode !== 'struck' && v.faction !== 'player') ai.mode = 'struck';
  let desired = v.heading;
  const T = ai.target;
  switch (ai.mode) {
    case 'struck': case 'drift': case 'wait':
      v.sailSet = 0; v.helmIn = 0; return;
    case 'hold':
      v.sailSet = 0; v.anchored = v.speed < 1.5; v.helmIn = 0; return;
    case 'lane': {
      v.anchored = false;
      if (!ai.lane.length) { ai.mode = 'drift'; return; }
      const isl = ISLAND[ai.lane[ai.laneI % ai.lane.length]];
      if (!ai.wp.lengthSq() && isl) { // approach point: off the island on the side we come from
        const a = Math.atan2(v.pos.x - isl.x, v.pos.z - isl.z);
        ai.wp.set(isl.x + Math.sin(a) * (isl.radius + 85), 0, isl.z + Math.cos(a) * (isl.radius + 85));
      }
      const dx = ai.wp.x - v.pos.x, dz = ai.wp.z - v.pos.z;
      if (dx * dx + dz * dz < 45 * 45) { ai.laneI++; ai.wp.set(0, 0, 0); }
      desired = Math.atan2(dx, dz); v.sailSet = 0.75;
      // spooked: a hostile close by
      if (v.hostileTo.size || (player.alive && v.pos.distanceTo(player.pos) < 70 && v.lastHit > -99)) { ai.mode = 'flee'; ai.target = player; }
      break;
    }
    case 'flee': {
      v.sailSet = 1;
      const src = T ?? player;
      desired = Math.atan2(v.pos.x - src.pos.x, v.pos.z - src.pos.z);
      if (v.def?.fights && src.alive) gunsAt(v, src, gun);
      if (v.pos.distanceTo(src.pos) > 520) { ai.mode = 'lane'; ai.wp.set(0, 0, 0); v.hostileTo.clear(); }
      break;
    }
    case 'intercept': case 'hunt': {
      v.anchored = false;
      if (!T || !T.alive) { ai.mode = v.faction === 'player' ? 'escort' : 'leave'; return; }
      const dx = T.pos.x - v.pos.x, dz = T.pos.z - v.pos.z, d = Math.hypot(dx, dz), b = Math.atan2(dx, dz);
      if (ai.mode === 'intercept' || d > 165) {
        // lead pursuit
        const tf = clamp(d / Math.max(4, v.topSpeed), 0, 25);
        desired = Math.atan2(dx + T.vel.x * tf * 0.6, dz + T.vel.z * tf * 0.6);
        v.sailSet = 1;
      } else {
        // broadside duel: present a loaded side at the preferred range
        const range = v.def?.range ?? 65;
        const rb = wrapPi(b - v.heading);
        let s: Side = rb >= 0 ? 1 : -1;
        if (v.reload[s] > 1.5 && v.reload[-s as Side] <= 0.3) s = -s as Side;
        desired = b - s * Math.PI / 2;
        if (d < range * 0.6) desired -= s * 0.45;           // open the range
        else if (d > range * 1.35) desired += s * 0.4;      // close it
        v.sailSet = d < range * 0.8 ? 0.5 : 0.75;
        if (ai.guns) gunsAt(v, T, gun);
      }
      if (ai.mode === 'hunt' && ai.guns && d <= 165) gunsAt(v, T, gun);
      break;
    }
    case 'leave': {
      v.sailSet = 1;
      desired = Math.atan2(v.pos.x - player.pos.x, v.pos.z - player.pos.z);
      break;
    }
    case 'escort': {
      v.anchored = false;
      // station astern of the flagship in an echelon
      const i = ai.slot, side = i % 2 ? 1 : -1, rank = Math.floor(i / 2) + 1;
      const sh = Math.sin(player.heading), ch = Math.cos(player.heading);
      const back = 16 + rank * 18 + player.length * 0.5, lat = side * (10 + rank * 7);
      _v.set(player.pos.x - sh * back + ch * lat, 0, player.pos.z - ch * back - sh * lat);
      const dx = _v.x - v.pos.x, dz = _v.z - v.pos.z, d = Math.hypot(dx, dz);
      // far: sail to the slot; in station: match heading and trim to hold it
      const ahead = dx * Math.sin(v.heading) + dz * Math.cos(v.heading);
      if (d > 30) { desired = Math.atan2(dx, dz); v.sailSet = 1; }
      else { desired = wrapPi(player.heading + clamp(Math.atan2(dx, dz) - player.heading, -0.5, 0.5) * clamp(d / 30, 0, 1)); v.sailSet = clamp(player.sail + ahead * 0.06, 0, 1); }
      // defend the flagship
      const foe = nearestFoe(v, ctx.ships, 150);
      if (foe && ai.guns) gunsAt(v, foe, gun);
      break;
    }
    case 'scout': {
      v.sailSet = 1;
      const dx = ai.wp.x - v.pos.x, dz = ai.wp.z - v.pos.z;
      desired = Math.atan2(dx, dz);
      if (dx * dx + dz * dz < 50 * 50 || ai.t > 70) { ai.mode = 'escort'; ai.t = 0; v.data.scoutDone = true; }
      break;
    }
  }
  // keep clear of other hulls (not the one we are boarding / ramming)
  for (const o of ctx.ships) {
    if (o === v || !o.alive || o === T && ai.mode === 'intercept') continue;
    const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z, d2 = dx * dx + dz * dz, r = (v.length + o.length) * 0.75 + 8;
    if (d2 > r * r) continue;
    const rb = wrapPi(Math.atan2(dx, dz) - v.heading);
    if (Math.abs(rb) < 1.1) desired = v.heading - Math.sign(rb || 1) * 0.8;
  }
  helmFor(v, ai, desired, wind, ocean, dt);
}

export function nearestFoe(v: Vessel, ships: Vessel[], within: number): Vessel | null {
  let best: Vessel | null = null, bd = within * within;
  for (const o of ships) {
    if (o === v || !o.alive || o.struck) continue;
    const hostile = v.faction === 'player' ? (o.faction !== 'player' && (o.hostileTo.size > 0 || o.data.hostile === true)) : o.faction === 'player' && v.data.hostile === true;
    if (!hostile) continue;
    const d = o.pos.distanceToSquared(v.pos);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
