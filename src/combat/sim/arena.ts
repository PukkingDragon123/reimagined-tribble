// Battle space: ship decks (outline mirrored from gfx/ship.ts Shape), planks + rope swings between hulls, island ground,
// the arena ring, and the sea around them. Pure (THREE math only).
import * as THREE from 'three';
import type { ShipDesign } from '../../data/types';
import type { ArenaDef } from '../../data/encounters';
import { PARTS } from '../../data/shipparts';
import type { Link, Team, Unit } from './types';

// ------------------------------------------------------------------------------------------------ hull outline (mirror of gfx/ship.ts)
interface Form { fb: number; draft: number; bul: number; bow: number; stern: number; sheer: number; transom: number; rake: number }
const FORMS: Record<string, Form> = {
  dinghy: { fb: 0.7, draft: 0.5, bul: 0.45, bow: 1.0, stern: 0.3, sheer: 0.32, transom: 0.62, rake: 0.5 },
  sloop: { fb: 0.95, draft: 0.85, bul: 0.6, bow: 1.5, stern: 0.4, sheer: 0.45, transom: 0.62, rake: 0.7 },
  cutter: { fb: 1.0, draft: 1.0, bul: 0.65, bow: 1.7, stern: 0.45, sheer: 0.5, transom: 0.6, rake: 0.8 },
  brig: { fb: 1.4, draft: 1.4, bul: 0.85, bow: 2.2, stern: 0.6, sheer: 0.75, transom: 0.68, rake: 1.0 },
  galleon: { fb: 1.9, draft: 2.0, bul: 1.0, bow: 2.8, stern: 0.9, sheer: 1.25, transom: 0.74, rake: 1.3 },
};
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
class Shape {
  B: number; zS: number; zB: number;
  constructor(public w: number, public l: number, public F: Form) { this.B = w / 2 + 0.32; this.zS = -l / 2 - F.stern; this.zB = l / 2 + F.bow; }
  hb(s: number) { const F = this.F; return s < 0.45 ? this.B * (F.transom + (1 - F.transom) * Math.sin((s / 0.45) * Math.PI / 2)) : this.B * Math.sqrt(Math.max(0, 1 - Math.pow((s - 0.45) / 0.55, 2.3))); }
  sheer(s: number) { return this.F.fb + this.F.sheer * (s > 0.45 ? ((s - 0.45) / 0.55) ** 2 : ((0.45 - s) / 0.45) ** 2 * 0.7); }
  keel(s: number) { return this.F.draft * (s > 0.78 ? Math.pow(Math.cos(((s - 0.78) / 0.22) * Math.PI / 2), 0.7) : 1 - 0.1 * ((0.78 - s) / 0.78) ** 2); }
  halfAt(s: number, y: number) {
    const k = this.keel(s); const phi = Math.min(1, Math.max(0, (y + k) / (this.sheer(s) + k)));
    const e = 1.55 + 1.9 * s; const f = 1 - Math.pow(1 - phi, e); const tum = 1 - 0.07 * sm(0.7, 1, phi);
    return this.hb(s) * f * tum;
  }
}

// ------------------------------------------------------------------------------------------------ types
export interface Obstacle { x: number; z: number; r: number; hx: number; hz: number; box: boolean; region: number; tag?: string; h: number }
export type RegionKind = 'deck' | 'plank' | 'ground' | 'ring';
export interface Region { idx: number; kind: RegionKind; ship: ShipSlot | null; link: Link | null; cx: number; cz: number; r: number }
export interface Rail { i: number; broken: boolean; z: number; side: 1 | -1; port: boolean }
export interface ShipSlot {
  idx: number; region: number; team: Team; design: ShipDesign; hull: string; w: number; l: number;
  x: number; z: number; deckY: number; bul: number;
  zLo: number; zHi: number; zS: number; zB: number;
  /** stations: z (local), walkable half-width, outer hull half-width */
  n: number; zs: Float32Array; half: Float32Array; outer: Float32Array;
  rails: Rail[];
  masts: THREE.Vector3[];   // local (x, deckY, z)
  holes: { x: number; z: number; r: number }[];
}
export interface GroundProvider {
  height(x: number, z: number): number;
  walkable?(x: number, z: number): boolean;
  obstacles?: { x: number; z: number; r: number }[];
  seaLevel?: number;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V();

// ------------------------------------------------------------------------------------------------ arena
export class Arena {
  def: ArenaDef;
  regions: Region[] = [];
  ships: ShipSlot[] = [];
  links: Link[] = [];
  obstacles: Obstacle[] = [];
  ground: GroundProvider | null = null;
  seaLevel = 0;
  hasSea = true;
  center = V();
  /** camera framing half-size */
  extent = 12;
  /** water swim limit around the centre */
  swimR = 30;
  /** walkable ground area (island / ring) */
  areaR = 10;
  private linkId = 0;

  constructor(def: ArenaDef, designs: { ally?: ShipDesign; enemy?: ShipDesign; ship?: ShipDesign }, ground?: GroundProvider | null, center?: THREE.Vector3) {
    this.def = def;
    if (def.kind === 'ships') {
      const ally = this.addShip(designs.ally!, 0), enemy = this.addShip(designs.enemy!, 1);
      // enemy at the origin, ally to its port (+x), bows +z
      const gap = def.gap ?? 2.4;
      const bA = Math.max(...Array.from(ally.outer)), bE = Math.max(...Array.from(enemy.outer));
      ally.x = bA + bE + gap; ally.z = def.stagger ?? 0; enemy.x = 0; enemy.z = 0;
      this.center.set(ally.x / 2, 0, (ally.z + enemy.z) / 2);
      this.extent = Math.max(ally.l, enemy.l) * 0.5 + 3;
      // planks across the gap (rails at those rows open up), rope swings from the enemy's yards
      const nP = def.planks ?? 2, nR = def.ropes ?? 2;
      const zLo = Math.max(ally.z + ally.zLo + 1.2, enemy.zLo + 1.2), zHi = Math.min(ally.z + ally.zHi - 2.2, enemy.zHi - 2.2);
      for (let i = 0; i < nP; i++) {
        const wz = nP === 1 ? (zLo + zHi) / 2 : zLo + ((zHi - zLo) * (i + 0.5)) / nP;
        this.addPlank(ally, enemy, this.snapRow(enemy, wz));
      }
      const ms = enemy.masts.length ? enemy.masts.map((m) => m.z + enemy.z) : [(zLo + zHi) / 2];
      for (let i = 0; i < nR; i++) {
        let wz = ms[i % ms.length] + (i >= ms.length ? 1.6 : 0);
        wz = Math.min(zHi, Math.max(zLo, wz));
        if (this.links.some((l) => Math.abs(l.a.z - wz) < 1.1)) wz = Math.min(zHi, wz + 1.4);
        this.addRope(ally, enemy, wz);
      }
    } else if (def.kind === 'deck') {
      const s = this.addShip(designs.ship ?? designs.enemy ?? designs.ally!, 0);
      s.x = 0; s.z = 0; this.extent = s.l * 0.5 + 2.5;
    } else if (def.kind === 'ring') {
      this.hasSea = false; this.areaR = def.radius;
      this.regions.push({ idx: 0, kind: 'ring', ship: null, link: null, cx: 0, cz: 0, r: def.radius });
      this.extent = def.radius;
    } else {
      this.ground = ground ?? { height: () => 0 };
      this.seaLevel = this.ground.seaLevel ?? 0;
      if (center) this.center.copy(center);
      this.areaR = def.radius;
      this.regions.push({ idx: 0, kind: 'ground', ship: null, link: null, cx: this.center.x, cz: this.center.z, r: def.radius });
      for (const o of this.ground.obstacles ?? []) {
        if (Math.hypot(o.x - this.center.x, o.z - this.center.z) < def.radius + o.r + 1) this.obstacles.push({ x: o.x, z: o.z, r: o.r, hx: 0, hz: 0, box: false, region: 0, h: 2 });
      }
      this.extent = def.radius;
    }
    // ship part obstacles (world)
    for (const s of this.ships) for (const o of this.shipObstacles(s)) this.obstacles.push(o);
    this.swimR = this.extent + 14;
  }

  // ---------------------------------------------------------------- ships
  private addShip(d: ShipDesign, team: Team): ShipSlot {
    const F = FORMS[d.hull] ?? FORMS.sloop; const { w, l } = d.grid; const S = new Shape(w, l, F); const deckY = F.fb;
    const n = 64; const zs = new Float32Array(n), half = new Float32Array(n), outer = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = 0.004 + (i / (n - 1)) * 0.99; const z = S.zS + (S.zB - S.zS) * s; zs[i] = z;
      const h = Math.max(0.02, S.halfAt(s, deckY) - 0.04);
      half[i] = Math.max(0, h - 0.09 - 0.05); outer[i] = h + 0.12;
    }
    const region = this.regions.length;
    const rails: Rail[] = [];
    const gun = new Set<string>();
    for (const p of d.parts) { const pd = PARTS[p.part]; if (!pd?.edge) continue; const sy = pd.size[1]; const side = p.x === 0 ? -1 : 1; for (let j = 0; j < sy; j++) gun.add(side + ':' + (p.y + j)); }
    for (let gy = 0; gy < l; gy++) for (const side of [-1, 1] as const) {
      const i = gy * 2 + (side > 0 ? 1 : 0);
      rails[i] = { i, broken: (d.damage?.railings ?? []).includes(i), z: l / 2 - (gy + 0.5), side, port: gun.has(side + ':' + gy) };
    }
    // walkable z range: where the deck is wide enough for a body
    let zLo = S.zS + 0.35, zHi = S.zB - 0.4;
    for (let i = n - 1; i >= 0; i--) if (half[i] > 0.55) { zHi = Math.min(zHi, zs[i]); break; }
    for (let i = 0; i < n; i++) if (half[i] > 0.55) { zLo = Math.max(zLo, zs[i]); break; }
    const masts: THREE.Vector3[] = [];
    for (const p of d.parts) if (p.part === 'mast') masts.push(V(p.x + 0.5 - w / 2, deckY, l / 2 - (p.y + 0.5)));
    const slot: ShipSlot = { idx: this.ships.length, region, team, design: d, hull: d.hull, w, l, x: 0, z: 0, deckY, bul: F.bul, zLo, zHi, zS: S.zS, zB: S.zB, n, zs, half, outer, rails, masts, holes: [] };
    this.ships.push(slot);
    this.regions.push({ idx: region, kind: 'deck', ship: slot, link: null, cx: 0, cz: 0, r: 0 });
    return slot;
  }

  private shipObstacles(s: ShipSlot): Obstacle[] {
    const out: Obstacle[] = []; const { w, l } = s;
    for (const p of s.design.parts) {
      if ((s.design.damage?.missing ?? []).includes(p.uid)) continue;
      const pd = PARTS[p.part]; const [sw, sl] = pd ? (p.rot % 2 ? [pd.size[1], pd.size[0]] : pd.size) : [1, 1];
      const cx = p.x + sw / 2 - w / 2, cz = l / 2 - (p.y + sl / 2);
      const X = s.x + cx, Z = s.z + cz;
      switch (p.part) {
        case 'lanterns': case 'ramp': break;
        case 'mast': out.push({ x: X, z: Z, r: 0.32, hx: 0, hz: 0, box: false, region: s.region, tag: 'mast', h: 9 }); break;
        case 'helm': out.push({ x: X, z: Z, r: 0.42, hx: 0, hz: 0, box: false, region: s.region, tag: 'helm', h: 1.4 }); break;
        case 'swivel': out.push({ x: X + (p.x === 0 ? -0.15 : 0.15), z: Z, r: 0.3, hx: 0, hz: 0, box: false, region: s.region, tag: 'gun', h: 1.1 }); break;
        case 'cannon': case 'long_nine': {
          const side = p.x === 0 ? -1 : 1; const hx = sw === 1 ? 0.42 : 0.7;
          out.push({ x: X + side * 0.1, z: Z, r: 0, hx, hz: sl / 2 - 0.25, box: true, region: s.region, tag: 'gun', h: 0.9 }); break;
        }
        case 'barrels': out.push({ x: X, z: Z, r: 0.46, hx: 0, hz: 0, box: false, region: s.region, tag: 'barrels', h: 1 }); break;
        default: out.push({ x: X, z: Z, r: 0, hx: sw / 2 - 0.12, hz: sl / 2 - 0.12, box: true, region: s.region, tag: p.part, h: 1.6 });
      }
    }
    return out;
  }

  /** z of the middle of the enemy grid row nearest world z (planks sit on whole rows) */
  private snapRow(s: ShipSlot, wz: number) { const lz = wz - s.z; const row = Math.round(s.l / 2 - lz - 0.5); return s.z + s.l / 2 - (Math.max(0, Math.min(s.l - 1, row)) + 0.5); }

  railIndex(s: ShipSlot, lz: number, side: number) { const row = Math.floor(s.l / 2 - lz); return row >= 0 && row < s.l ? row * 2 + (side > 0 ? 1 : 0) : -1; }

  private addPlank(a: ShipSlot, b: ShipSlot, wz: number) {
    // a is at +x of b: a's starboard (-x) faces b's port (+x)
    const ha = this.halfAt(a, wz - a.z), hb = this.halfAt(b, wz - b.z);
    const A = V(a.x - ha + 0.6, a.deckY, wz), B = V(b.x + hb - 0.6, b.deckY, wz);
    const region = this.regions.length;
    const link: Link = { id: ++this.linkId, kind: 'plank', a: A, b: B, ra: a.region, rb: b.region, busy: 0 };
    this.links.push(link);
    this.regions.push({ idx: region, kind: 'plank', ship: null, link, cx: (A.x + B.x) / 2, cz: wz, r: 0 });
    // the boarders hack the rails open where the planks land
    for (const [s, side] of [[a, -1], [b, 1]] as [ShipSlot, number][]) { const ri = this.railIndex(s, wz - s.z, side); if (ri >= 0) s.rails[ri].broken = true; }
  }
  plankRegion(link: Link) { return this.regions.find((r) => r.link === link)?.idx ?? -1; }

  private addRope(a: ShipSlot, b: ShipSlot, wz: number) {
    const ha = this.halfAt(a, wz - a.z), hb = this.halfAt(b, wz - b.z);
    const A = V(a.x - ha + 0.55, a.deckY, wz), B = V(b.x + hb - 0.9, b.deckY, wz);
    const top = V((a.x - ha + b.x + hb) / 2 - 0.6, Math.max(a.deckY, b.deckY) + 7.2, wz);
    this.links.push({ id: ++this.linkId, kind: 'rope', a: A, b: B, ra: a.region, rb: b.region, top, busy: 0 });
  }

  /** walkable half-width at local z */
  halfAt(s: ShipSlot, lz: number) { return this.sample(s, s.half, lz); }
  outerAt(s: ShipSlot, lz: number) { if (lz < s.zS || lz > s.zB) return 0; return this.sample(s, s.outer, lz); }
  private sample(s: ShipSlot, arr: Float32Array, lz: number) {
    const f = ((lz - s.zs[0]) / (s.zs[s.n - 1] - s.zs[0])) * (s.n - 1);
    if (f <= 0) return arr[0]; if (f >= s.n - 1) return arr[s.n - 1];
    const i = Math.floor(f), t = f - i; return arr[i] + (arr[i + 1] - arr[i]) * t;
  }
  bulTop(s: ShipSlot, lz: number, side: number) { const ri = this.railIndex(s, lz, side); return ri >= 0 && s.rails[ri].port ? s.bul * 0.32 : s.bul; }

  // ---------------------------------------------------------------- queries
  /** surface height of a region at (x, z) */
  heightAt(region: number, x: number, z: number): number {
    if (region < 0) return this.seaLevel;
    const R = this.regions[region];
    switch (R.kind) {
      case 'deck': return R.ship!.deckY;
      case 'plank': { const L = R.link!; const t = this.plankT(L, x, z); return L.a.y + (L.b.y - L.a.y) * t + Math.sin(t * Math.PI) * 0.12; }
      case 'ring': return 0;
      default: return this.ground!.height(x, z);
    }
  }
  plankT(L: Link, x: number, z: number) { const dx = L.b.x - L.a.x, dz = L.b.z - L.a.z; const d2 = dx * dx + dz * dz || 1; return Math.min(1, Math.max(0, ((x - L.a.x) * dx + (z - L.a.z) * dz) / d2)); }

  /** which region is under a point (for landing / spawning); -1 = water / nothing */
  regionAt(x: number, z: number): number {
    for (const s of this.ships) {
      const lz = z - s.z, lx = x - s.x;
      if (lz >= s.zLo - 0.2 && lz <= s.zHi + 0.2 && Math.abs(lx) <= this.halfAt(s, lz) + 0.05) return s.region;
    }
    for (const R of this.regions) {
      if (R.kind === 'plank') { const L = R.link!; const t = this.plankT(L, x, z); const px = L.a.x + (L.b.x - L.a.x) * t, pz = L.a.z + (L.b.z - L.a.z) * t; if (t > 0 && t < 1 && Math.hypot(x - px, z - pz) < 0.45) return R.idx; }
      if (R.kind === 'ring') return R.idx;
      if (R.kind === 'ground') {
        if (this.ground!.height(x, z) < this.seaLevel - 0.3) return -1;
        return R.idx;
      }
    }
    return -1;
  }

  shipOf(region: number): ShipSlot | null { const R = this.regions[region]; return R?.ship ?? null; }
  /** region the unit counts as for team logic (planks belong to neither) */
  isDeckOf(region: number, team: Team) { const s = this.shipOf(region); return !!s && s.team === team; }

  // ---------------------------------------------------------------- movement constraints
  /** keep a unit inside its region; returns 'over' when it went over the side (now in the water), 'wall' on a hard bounce */
  constrain(u: Unit, airborne: boolean): '' | 'over' | 'wall' | 'rail' {
    const r = u.radius;
    if (u.region < 0) { this.constrainWater(u); return ''; }
    const R = this.regions[u.region];
    let res: '' | 'over' | 'wall' | 'rail' = '';
    if (R.kind === 'deck') res = this.constrainDeck(u, R.ship!, airborne);
    else if (R.kind === 'plank') {
      const L = R.link!; const t = this.plankT(L, u.pos.x, u.pos.z);
      const px = L.a.x + (L.b.x - L.a.x) * t, pz = L.a.z + (L.b.z - L.a.z) * t;
      const ox = u.pos.x - px, oz = u.pos.z - pz; const off = Math.hypot(ox, oz);
      if (t <= 0.001 || t >= 0.999) {
        u.region = t <= 0.001 ? L.ra : L.rb;
        const s = this.shipOf(u.region)!; const lx = u.pos.x - s.x; const lz = u.pos.z - s.z; const h = this.halfAt(s, lz) - r * 0.7;
        if (Math.abs(lx) > h) u.pos.x = s.x + Math.sign(lx) * h - Math.sign(lx) * 0.05;
      } else if (off > 0.32) {
        if (airborne || u.vel.lengthSq() > 30) { u.region = -1; return 'over'; }
        u.pos.x = px + (ox / off) * 0.32; u.pos.z = pz + (oz / off) * 0.32;
      }
    } else if (R.kind === 'ring') {
      const d = Math.hypot(u.pos.x, u.pos.z), m = R.r - r;
      if (d > m) { u.pos.x *= m / d; u.pos.z *= m / d; const vr = (u.vel.x * u.pos.x + u.vel.z * u.pos.z) / m; if (vr > 0) { u.vel.x -= (u.pos.x / m) * vr * 1.3; u.vel.z -= (u.pos.z / m) * vr * 1.3; if (vr > 6) res = 'wall'; } }
    } else {
      const dx = u.pos.x - R.cx, dz = u.pos.z - R.cz; const d = Math.hypot(dx, dz), m = R.r - r;
      if (d > m) { u.pos.x = R.cx + (dx / d) * m; u.pos.z = R.cz + (dz / d) * m; const vr = (u.vel.x * dx + u.vel.z * dz) / d; if (vr > 0) { u.vel.x -= (dx / d) * vr; u.vel.z -= (dz / d) * vr; } }
      if (this.ground!.height(u.pos.x, u.pos.z) < this.seaLevel - 0.35) { u.region = -1; return 'over'; }
      const wk = this.ground!.walkable;
      if (wk && !airborne && !wk(u.pos.x, u.pos.z)) { u.pos.x -= u.vel.x / 60; u.pos.z -= u.vel.z / 60; }
    }
    this.pushObstacles(u);
    return res;
  }

  private constrainDeck(u: Unit, s: ShipSlot, airborne: boolean): '' | 'over' | 'wall' | 'rail' {
    const r = u.radius; let lz = u.pos.z - s.z; let lx = u.pos.x - s.x;
    if (lz < s.zLo) { if (airborne && u.pos.y - s.deckY > s.bul) { u.region = -1; return 'over'; } lz = s.zLo; if (u.vel.z < 0) u.vel.z *= -0.2; }
    if (lz > s.zHi) { if (airborne && u.pos.y - s.deckY > s.bul) { u.region = -1; return 'over'; } lz = s.zHi; if (u.vel.z > 0) u.vel.z *= -0.2; }
    const h = Math.max(0.05, this.halfAt(s, lz) - r * 0.7);
    let res: '' | 'over' | 'wall' | 'rail' = '';
    if (Math.abs(lx) > h) {
      const side = Math.sign(lx) as 1 | -1;
      // a plank door: step onto it
      for (const L of this.links) {
        if (L.kind !== 'plank') continue;
        const end = L.ra === s.region ? L.a : L.rb === s.region ? L.b : null; if (!end) continue;
        if (Math.sign(end.x - s.x) !== side || Math.abs(end.z - u.pos.z) > 0.42) continue;
        if (!airborne) { u.region = this.plankRegion(L); u.pos.z = end.z + Math.max(-0.25, Math.min(0.25, u.pos.z - end.z)); u.pos.x = s.x + lx; return ''; }
      }
      const ri = this.railIndex(s, lz, side); const broken = ri >= 0 ? s.rails[ri].broken : false;
      const out = u.vel.x * side;
      const above = u.pos.y - s.deckY;
      if (airborne || out > 5.5) {
        if (broken || above > this.bulTop(s, lz, side) * 0.85) { u.region = -1; u.pos.z = s.z + lz; return 'over'; }
        if (ri >= 0 && out > 7.2) { s.rails[ri].broken = true; u.region = -1; u.pos.z = s.z + lz; return 'rail'; }
        lx = side * h; if (out > 0) u.vel.x = -u.vel.x * 0.3; res = 'wall';
      } else { lx = side * h; if (out > 0) u.vel.x = 0; }
    }
    u.pos.x = s.x + lx; u.pos.z = s.z + lz;
    // deck holes (anchor drop)
    for (const H of s.holes) { const dx = lx - H.x, dz = lz - H.z; const d = Math.hypot(dx, dz); if (d < H.r + r * 0.5 && d > 1e-4) { u.pos.x = s.x + H.x + (dx / d) * (H.r + r * 0.5); u.pos.z = s.z + H.z + (dz / d) * (H.r + r * 0.5); } }
    return res;
  }

  pushObstacles(u: Unit) {
    const r = u.radius * 0.85;
    for (const o of this.obstacles) {
      if (o.region !== u.region) continue;
      if (u.pos.y - this.heightAt(o.region, o.x, o.z) > o.h) continue;
      if (!o.box) {
        const dx = u.pos.x - o.x, dz = u.pos.z - o.z; const d2 = dx * dx + dz * dz; const m = o.r + r;
        if (d2 < m * m) { const d = Math.sqrt(d2) || 1e-3; u.pos.x = o.x + (dx / d) * m; u.pos.z = o.z + (dz / d) * m; const vn = (u.vel.x * dx + u.vel.z * dz) / d; if (vn < 0) { u.vel.x -= (dx / d) * vn; u.vel.z -= (dz / d) * vn; } }
      } else {
        const cx = Math.max(o.x - o.hx, Math.min(o.x + o.hx, u.pos.x)), cz = Math.max(o.z - o.hz, Math.min(o.z + o.hz, u.pos.z));
        let dx = u.pos.x - cx, dz = u.pos.z - cz; let d = Math.hypot(dx, dz);
        if (d < r) {
          if (d < 1e-4) { // centre inside the box: out along the shallow axis
            const px = o.hx - Math.abs(u.pos.x - o.x), pz = o.hz - Math.abs(u.pos.z - o.z);
            if (px < pz) { dx = Math.sign(u.pos.x - o.x) || 1; dz = 0; } else { dz = Math.sign(u.pos.z - o.z) || 1; dx = 0; }
            u.pos.x = dx ? o.x + dx * (o.hx + r) : u.pos.x; u.pos.z = dz ? o.z + dz * (o.hz + r) : u.pos.z; continue;
          }
          u.pos.x = cx + (dx / d) * r; u.pos.z = cz + (dz / d) * r;
          const vn = (u.vel.x * dx + u.vel.z * dz) / d; if (vn < 0) { u.vel.x -= (dx / d) * vn; u.vel.z -= (dz / d) * vn; }
        }
      }
    }
  }

  /** swimmers stay out of hulls and near the fight */
  private constrainWater(u: Unit) {
    for (const s of this.ships) {
      const lz = u.pos.z - s.z, lx = u.pos.x - s.x; const o = this.outerAt(s, lz) + u.radius * 0.6;
      if (o > 0 && Math.abs(lx) < o) {
        // out through the nearest side (or the bow / stern ends)
        const ex = o - Math.abs(lx), ez = Math.min(lz - s.zS, s.zB - lz) + u.radius;
        if (ex < ez) u.pos.x = s.x + (Math.sign(lx) || 1) * o; else u.pos.z = s.z + (lz - s.zS < s.zB - lz ? s.zS - u.radius : s.zB + u.radius);
      }
    }
    const dx = u.pos.x - this.center.x, dz = u.pos.z - this.center.z; const d = Math.hypot(dx, dz);
    if (d > this.swimR) { u.pos.x = this.center.x + (dx / d) * this.swimR; u.pos.z = this.center.z + (dz / d) * this.swimR; }
  }

  /** nearest point a swimmer can climb out at (and the region it leads to) */
  climbSpot(p: THREE.Vector3, prefer: number, out: THREE.Vector3): number {
    let best = -1, bd = Infinity;
    for (const s of this.ships) {
      const lz = Math.max(s.zLo + 0.6, Math.min(s.zHi - 0.6, p.z - s.z)); const side = p.x - s.x >= 0 ? 1 : -1;
      const ox = s.x + side * (this.outerAt(s, lz) + 0.35), oz = s.z + lz;
      const d = Math.hypot(p.x - ox, p.z - oz) - (s.region === prefer ? 4 : 0);
      if (d < bd) { bd = d; best = s.region; out.set(ox, this.seaLevel, oz); }
    }
    if (this.ground) {
      // walk out of the shallows: step toward the arena centre
      const R = this.regions[0]; const dx = R.cx - p.x, dz = R.cz - p.z; const d = Math.hypot(dx, dz) || 1;
      out.set(p.x + (dx / d) * 2, this.seaLevel, p.z + (dz / d) * 2); return 0;
    }
    return best;
  }
  /** where a climber lands on deck */
  climbLanding(region: number, from: THREE.Vector3, out: THREE.Vector3) {
    const s = this.shipOf(region); if (!s) return out.copy(from);
    const lz = Math.max(s.zLo + 0.5, Math.min(s.zHi - 0.5, from.z - s.z)); const side = from.x - s.x >= 0 ? 1 : -1;
    return out.set(s.x + side * (this.halfAt(s, lz) - 0.55), s.deckY, s.z + lz);
  }

  // ---------------------------------------------------------------- navigation
  /** next waypoint for a unit heading to (region, point) */
  route(u: Unit, goalRegion: number, goal: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    if (u.region === goalRegion || u.region < 0 || this.sameArea(u.region, goalRegion)) return out.copy(goal);
    const R = this.regions[u.region];
    if (R.kind === 'plank') { const L = R.link!; const toB = this.sideOf(L, goalRegion) === 'b'; return out.copy(toB ? L.b : L.a).add(_v.set(toB ? -0.6 : 0.6, 0, 0)); }
    if (goalRegion < 0) return out.copy(goal); // into the sea: go to the rail and look
    let best: Link | null = null, bd = Infinity;
    for (const L of this.links) {
      const mine = L.ra === u.region ? L.a : L.rb === u.region ? L.b : null; const theirs = L.ra === goalRegion ? L.a : L.rb === goalRegion ? L.b : null;
      if (!mine || !theirs) continue;
      const d = u.pos.distanceTo(mine) + theirs.distanceTo(goal) + (L.kind === 'rope' ? 1.5 : 0) + (L.busy > 0 ? 2 : 0);
      if (d < bd) { bd = d; best = L; }
    }
    if (!best) return out.copy(goal);
    u.path = best; u.pathDir = best.ra === u.region ? 1 : -1;
    const end = u.pathDir === 1 ? best.a : best.b;
    if (best.kind === 'plank') { const s = this.shipOf(u.region)!; const side = Math.sign(end.x - s.x); return out.set(end.x + side * 0.9, end.y, end.z); }
    return out.copy(end);
  }
  private sideOf(L: Link, region: number): 'a' | 'b' { if (L.rb === region) return 'b'; if (L.ra === region) return 'a'; const s = this.shipOf(region); if (!s) return 'b'; return Math.abs(L.b.x - s.x) < Math.abs(L.a.x - s.x) ? 'b' : 'a'; }
  private sameArea(a: number, b: number) { if (a < 0 || b < 0) return false; const A = this.regions[a].kind, B = this.regions[b].kind; return (A === 'ground' || A === 'ring') && (B === 'ground' || B === 'ring'); }

  /** free deck / ground spots for spawning: side 'ally' | 'enemy' | 'center' */
  spawnSpots(side: 'ally' | 'enemy' | 'center', n: number, rnd: () => number): { pos: THREE.Vector3; region: number }[] {
    const out: { pos: THREE.Vector3; region: number }[] = [];
    const free = (x: number, z: number, region: number, r = 0.55) => {
      for (const o of this.obstacles) { if (o.region !== region) continue; if (o.box ? Math.abs(x - o.x) < o.hx + r && Math.abs(z - o.z) < o.hz + r : Math.hypot(x - o.x, z - o.z) < o.r + r) return false; }
      for (const q of out) if (q.pos.distanceTo(_v.set(x, q.pos.y, z)) < 1.1) return false;
      return true;
    };
    const def = this.def;
    if (def.kind === 'ships' || def.kind === 'deck') {
      const s = def.kind === 'deck' ? this.ships[0] : side === 'ally' ? this.ships[0] : this.ships[1];
      const pool: THREE.Vector3[] = [];
      for (let gy = 0; gy < s.l; gy++) for (let gx = 0; gx < s.w; gx++) {
        const lx = gx + 0.5 - s.w / 2, lz = s.l / 2 - (gy + 0.5);
        if (lz < s.zLo + 0.3 || lz > s.zHi - 0.3 || Math.abs(lx) > this.halfAt(s, lz) - 0.45) continue;
        if (def.kind === 'deck') { if (side === 'ally' && lz > -0.5) continue; if (side !== 'ally' && lz < 0.5) continue; }
        pool.push(V(s.x + lx + (rnd() - 0.5) * 0.3, s.deckY, s.z + lz + (rnd() - 0.5) * 0.3));
      }
      // nearest the other ship first (boarders crowd the rail facing the fight)
      const cx = this.center.x;
      pool.sort((a, b) => (Math.abs(a.x - cx) - Math.abs(b.x - cx)) + (rnd() - 0.5) * 2.2);
      for (const p of pool) { if (out.length >= n) break; if (free(p.x, p.z, s.region)) out.push({ pos: p, region: s.region }); }
      while (out.length < n) out.push({ pos: V(s.x + (rnd() - 0.5) * 0.6, s.deckY, s.z + (rnd() - 0.5) * 2), region: s.region });
      return out;
    }
    const R = this.regions[0]; const zSign = side === 'ally' ? -1 : side === 'enemy' ? 1 : 0;
    for (let k = 0; k < n * 40 && out.length < n; k++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R.r * 0.62;
      let x = R.cx + Math.sin(a) * d * 0.9, z = R.cz + Math.cos(a) * d * 0.45 + zSign * R.r * 0.42;
      if (zSign === 0) { x = R.cx + Math.sin(a) * d * 0.5; z = R.cz + Math.cos(a) * d * 0.5; }
      if (this.ground && this.ground.height(x, z) < this.seaLevel + 0.1) continue;
      if (this.ground?.walkable && !this.ground.walkable(x, z)) continue;
      if (free(x, z, 0)) out.push({ pos: V(x, this.heightAt(0, x, z), z), region: 0 });
    }
    while (out.length < n) out.push({ pos: V(R.cx + (rnd() - 0.5) * 2, 0, R.cz + zSign * R.r * 0.4), region: 0 });
    return out;
  }
}
