// A ship at sea: the gfx ShipModel (near + far LOD) plus sailing physics (point of sail, momentum, rudder inertia,
// leeway, heel, tacking through the wind), grounding, ship-to-ship collisions, damage (rails, sails, fire, hull),
// striking colours and sinking. Frame: heading h -> forward (sin h, 0, cos h); local +x = port; turning to port
// raises h. The group is posed with rotation (-pitch, heading, roll, 'YXZ'); roll + = heeled to starboard.
import * as THREE from 'three';
import { buildShip, type ShipModel } from '../gfx/ship';
import { SHIP_PRESETS } from '../gfx/ship/presets';
import type { Ocean, HullPose } from '../gfx/ocean';
import { ENV } from '../gfx/sky';
import { fx, type FxEmitter } from '../gfx/fx';
import { HULLS } from '../data/shipparts';
import { HANDLING, SEA, sailDrive, SEA_DESIGNS, type Handling, type Faction, type SeaShipDef } from '../data/sea';
import type { ShipDesign } from '../data/types';
import { audio } from '../core/audio';
import { clamp, damp, wrapPi } from '../core/util';

export type Side = 1 | -1; // +1 port, -1 starboard
export interface GunMount { side: Side; local: THREE.Vector3; kind: string }
/** broadside weight per gun mount (a long nine has two mounts) */
const GUN_PARTS: Record<string, number> = { cannon: 1, long_nine: 0.75, swivel: 0.5 };

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _w2 = new THREE.Vector2(), _q = new THREE.Quaternion();

/** A design from SHIP_PRESETS / SEA_DESIGNS by id (deep copy: damage is written into it). */
export function designFor(id: string): ShipDesign {
  const src = (SHIP_PRESETS as Record<string, ShipDesign>)[id] ?? SEA_DESIGNS[id]?.() ?? SHIP_PRESETS.sloop;
  return JSON.parse(JSON.stringify(src));
}

/** Sails that set and furl: canvas below the line (1 - out) of each sail is cut away, a stowed band stays at the head.
 *  The hole test is done here (alphaTest 0): the style layer then treats the canvas as solid cloth (inked, no leaf glow). */
function furlable(model: ShipModel, out: { value: number }) {
  const mesh = model.group.getObjectByName('sails') as THREE.Mesh;
  if (!mesh) return null;
  const m = mesh.material as THREE.MeshStandardMaterial;
  const cut = (m.alphaTest || 0.5).toFixed(3);
  m.alphaTest = 0;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uSailOut = out;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSailOut;')
      .replace('#include <alphatest_fragment>', `if (diffuseColor.a < ${cut}) discard;
        if (vRope < 0.5) { float fv = clamp((fract(vAlphaMapUv.y * 4.0) - 0.02) / 0.96, 0.0, 1.0); if (fv < 0.92 - uSailOut * 0.92) discard; }
        else if (uSailOut < 0.55) discard;
        #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'ship-sail-v3-furl';
  m.needsUpdate = true;
  return mesh;
}

export class Vessel {
  static nextId = 1;
  readonly id = Vessel.nextId++;
  readonly root = new THREE.Group();
  design: ShipDesign;
  def: SeaShipDef | null;
  faction: Faction;
  name: string;
  isPlayer = false;
  hull: Handling;
  spec: { speed: number; turn: number; maxHp: number };
  near: ShipModel | null = null;
  far: ShipModel | null = null;
  length = 12; beam = 4; deckY = 1; mastTop = 12; draft = 1;
  guns: GunMount[] = [];
  /** balls a broadside fires per side */
  balls: Record<Side, number> = { 1: 3, [-1]: 3 } as Record<Side, number>;
  // ---- physics
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  heading = 0;
  /** surge (m/s forward), sway (m/s to port), yaw rate (rad/s, + = to port) */
  u = 0; v = 0; r = 0;
  /** helm input -1..1 (+ = port / left), actual rudder */
  helmIn = 0; rudder = 0;
  /** sail setting target / actual (0..1) */
  sailSet = 1; sail = 1;
  anchored = false;
  drive = 0; offWind = Math.PI; luff = 0; windF = 1; topSpeed = 10;
  /** AI handicap / boost on top speed */
  speedMul = 1;
  heel = 0; pitch = 0; roll = 0; y = 0;
  pose: HullPose = { y: 0, pitch: 0, roll: 0, normal: new THREE.Vector3(0, 1, 0) };
  grounded = 0; private groundCd = 0; bumpCd = 0;
  // ---- state
  hp: number; maxHp: number;
  struck = false; sinking = 0; sunk = false; private sinkSide = 1;
  reload: Record<Side, number> = { 1: 0, [-1]: 0 } as Record<Side, number>;
  reloadMax = SEA.gun.reload;
  lastHit = -99; lastHitBy: Vessel | null = null; hostileTo = new Set<Vessel>();
  fires: { cell: number; t: number; e: FxEmitter[] }[] = [];
  private smoke: FxEmitter | null = null;
  readonly sailOut = { value: 1 };
  /** the detailed model's canvas (its shadow goes with it when furled) */
  private nearSails: THREE.Mesh | null = null;
  lod: 'near' | 'far' = 'near';
  /** called once when she slips under */
  onSunk: ((v: Vessel) => void) | null = null;
  onHit: ((v: Vessel, dmg: number, kind: string) => void) | null = null;
  /** free per-vessel data for AI / director */
  data: Record<string, unknown> = {};
  private time = 0;

  constructor(design: ShipDesign, o: { def?: SeaShipDef | null; faction?: Faction; name?: string; player?: boolean; near?: boolean } = {}) {
    this.design = design;
    this.def = o.def ?? null;
    this.faction = o.faction ?? this.def?.faction ?? 'player';
    this.name = o.name ?? this.def?.name ?? design.name;
    this.isPlayer = !!o.player;
    this.hull = HANDLING[design.hull] ?? HANDLING.sloop;
    const H = HULLS[design.hull] ?? HULLS.sloop;
    this.spec = { speed: H.speed, turn: H.turn, maxHp: H.maxHp };
    this.maxHp = design.maxHp || H.maxHp; this.hp = Math.max(1, Math.min(this.maxHp, design.hp ?? this.maxHp));
    this.draft = this.hull.draft;
    this.reloadMax = SEA.gun.reload * (this.isPlayer ? 1 : SEA.gun.aiReload * (this.def?.reload ?? 1));
    this.far = buildShip(design, { detail: 'far' });
    this.root.add(this.far.group);
    furlable(this.far, this.sailOut);
    this.mountGuns(this.far);
    if (o.near !== false) this.ensureNear();
    else this.setLod('far');
    const m = this.near ?? this.far;
    this.length = m.length; this.beam = m.beam; this.deckY = m.deckY; this.mastTop = m.bounds.max.y - 1.2;
    this.root.name = 'vessel:' + this.name;
  }

  /** build the detailed model (once) */
  ensureNear() {
    if (this.near) return this.near;
    const n = (this.near = buildShip(this.design, { detail: 'near' }));
    n.group.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { me.castShadow = true; me.receiveShadow = true; } });
    this.root.add(n.group);
    this.nearSails = furlable(n, this.sailOut);
    this.length = n.length; this.beam = n.beam; this.deckY = n.deckY; this.mastTop = n.bounds.max.y - 1.2;
    this.mountGuns(n);
    this.dmgU = null;
    if (this.design.damage && (this.design.damage.sails || this.design.damage.railings?.length || this.hp < this.maxHp)) this.refreshDamage();
    this.setLod(this.lod);
    return n;
  }
  get model(): ShipModel { return (this.lod === 'near' && this.near) || this.far; }

  setLod(l: 'near' | 'far') {
    if (l === 'near' && !this.near) this.ensureNear();
    this.lod = l;
    if (this.near) this.near.group.visible = l === 'near';
    this.far.group.visible = l === 'far' || !this.near;
  }

  private mountGuns(m: ShipModel) {
    this.guns = [];
    const half = m.beam / 2;
    for (const o of m.partObjects.values()) {
      const kind = o.userData.part as string; const k = GUN_PARTS[kind]; if (!k) continue;
      const side: Side = o.position.x >= 0 ? 1 : -1;
      const n = kind === 'long_nine' ? 2 : 1;
      for (let i = 0; i < n; i++) this.guns.push({ side, kind, local: new THREE.Vector3(side * (half + 0.15), m.deckY + (kind === 'swivel' ? 1.0 : 0.55), o.position.z + (n > 1 ? (i - 0.5) * 0.9 : 0)) });
    }
    for (const s of [1, -1] as Side[]) {
      const g = this.guns.filter((x) => x.side === s).reduce((a, x) => a + GUN_PARTS[x.kind], 0);
      const base = Math.round(g * SEA.gun.perGun);
      this.balls[s] = this.isPlayer ? clamp(base, SEA.gun.minBalls, SEA.gun.maxBalls) : clamp(base, 1, SEA.gun.maxBalls);
      if (!this.guns.some((x) => x.side === s)) { // no gun on that side: a swivel's worth at the rail amidships
        this.guns.push({ side: s, kind: 'swivel', local: new THREE.Vector3(s * (half + 0.15), m.deckY + 1, 0) });
        if (!this.isPlayer) this.balls[s] = 1;
      }
    }
  }

  /** muzzle i of the side in world space */
  muzzle(side: Side, i: number, out: THREE.Vector3) {
    const list = this.guns.filter((g) => g.side === side);
    const g = list[i % list.length];
    out.copy(g.local);
    const lap = Math.floor(i / list.length);
    if (lap) out.z += ((lap % 2) ? 1 : -1) * Math.ceil(lap / 2) * 0.8;
    out.z = clamp(out.z, -this.length * 0.42, this.length * 0.42);
    return this.root.localToWorld(out);
  }

  forward(out: THREE.Vector3) { return out.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  port(out: THREE.Vector3) { return out.set(Math.cos(this.heading), 0, -Math.sin(this.heading)); }
  get speed() { return Math.hypot(this.u, this.v); }
  get alive() { return !this.sunk && this.sinking === 0; }
  get hpFrac() { return this.hp / this.maxHp; }

  /** world point -> ship-local x (port +), z (bow +) on the water plane */
  toLocal2(p: THREE.Vector3, out: THREE.Vector2) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, c = Math.cos(this.heading), s = Math.sin(this.heading);
    return out.set(dx * c - dz * s, dx * s + dz * c);
  }

  // ------------------------------------------------------------------------------------------------ physics
  step(dt: number, ocean: Ocean, wind: THREE.Vector2) {
    this.time += dt;
    if (this.sunk) return;
    if (this.sinking > 0) { this.sinkStep(dt, ocean); return; }
    const H = this.hull;
    // rudder and canvas have travel: weight in the controls
    const rr = dt / H.helm; this.rudder += clamp(this.helmIn - this.rudder, -rr, rr);
    const sailT = this.struck ? 0 : this.sailSet;
    this.sail += clamp(sailT - this.sail, -dt / 2.2, dt / 2.6);
    // point of sail on the true wind
    const ws = wind.length() || 0.001, wx = wind.x / ws, wz = wind.y / ws;
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    this.offWind = Math.acos(clamp(-(sh * wx + ch * wz), -1, 1));
    const drive = sailDrive(this.offWind, H.noGo);
    this.drive = drive;
    this.luff = this.sail * clamp(1 - (this.offWind - H.noGo * 0.6) / (H.noGo * 0.6), 0, 1);
    this.windF = clamp(SEA.wind.base + ws * SEA.wind.per, SEA.wind.min, SEA.wind.max);
    const sails = 1 - 0.6 * (this.design.damage?.sails ?? 0);
    const hullF = 0.72 + 0.28 * clamp(this.hp / this.maxHp * 1.4, 0, 1);
    this.topSpeed = this.spec.speed * this.windF * sails * hullF * this.speedMul;
    let vT = this.topSpeed * drive * this.sail;
    if (this.anchored) vT = 0;
    // surge: heavy hulls gather and lose way slowly
    const k = (vT > this.u ? H.accel : H.drag) * (this.anchored ? 8 : 1) * (this.grounded > 0 ? 4 : 1);
    this.u += (vT - this.u) * (1 - Math.exp(-k * dt));
    this.u -= Math.abs(this.r) * this.u * H.turnBleed * dt;
    // yaw: rudder bites with way on; a little steerage even when slow so she can be brought out of irons
    const sf = 0.2 + 0.8 * clamp(Math.abs(this.u) / (0.55 * this.spec.speed), 0, 1);
    const rT = this.rudder * this.spec.turn * H.yawMax * sf * (this.anchored ? 0.2 : 1) * (this.u < -0.2 ? -1 : 1);
    this.r += (rT - this.r) * (1 - Math.exp(-H.yawK * dt));
    this.heading = wrapPi(this.heading + this.r * dt);
    // sway: leeway (pushed downwind) + collision kicks, damped by the keel
    const wLx = wx * ch - wz * sh; // the wind blows toward local +x (port) by this much
    const vLee = wLx * H.leeway * Math.abs(this.u) * this.sail * this.windF;
    this.v += (vLee - this.v) * (1 - Math.exp(-H.keel * dt));
    const px = ch, pz = -sh;
    this.vel.set(sh * this.u + px * this.v, 0, ch * this.u + pz * this.v);
    this.pos.addScaledVector(this.vel, dt);
    // heel: sail pressure to leeward + outward in turns; damage lists her
    const press = this.sail * Math.max(drive, 0.25) * this.windF * this.windF;
    const list = this.hp < this.maxHp * 0.35 ? (0.35 - this.hp / this.maxHp) * 0.25 * this.sinkSide : 0;
    const heelT = clamp(-wLx * H.heel * press + this.r * this.u * H.turnHeel + list, -0.34, 0.34);
    this.heel = damp(this.heel, heelT, 1.6, dt);
    this.groundCd -= dt; this.bumpCd -= dt;
    this.groundCheck(dt, ocean);
    this.applyPose(dt, ocean);
    // fire: crews fight it; it eats the hull meanwhile
    if (this.fires.length) this.fireStep(dt);
  }

  private applyPose(dt: number, ocean: Ocean) {
    ocean.hullPose(this.pos.x, this.pos.z, this.heading, this.length, this.beam, this.pose);
    this.y = damp(this.y, this.pose.y, 6, dt);
    const accelPitch = clamp(-(this.u - (this.root.userData.pu ?? this.u)) / Math.max(dt, 1e-3) * 0.01, -0.03, 0.03);
    this.root.userData.pu = this.u;
    this.pitch = damp(this.pitch, this.pose.pitch + accelPitch, 5, dt);
    this.roll = damp(this.roll, this.pose.roll * 0.9 + this.heel, 5, dt);
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.set(-this.pitch, this.heading, this.roll, 'YXZ');
  }

  /** keel against the bottom: stop her, push toward deep water, splinter the hull */
  private groundCheck(dt: number, ocean: Ocean) {
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    let worst = 0, cx = 0, cz = 0;
    for (const f of [0.42, 0, -0.38]) {
      const x = this.pos.x + sh * this.length * f, z = this.pos.z + ch * this.length * f;
      const d = ocean.depthAt(x, z);
      const pen = this.draft + 0.15 - d;
      if (pen > worst) { worst = pen; cx = x; cz = z; }
    }
    if (worst <= 0) { this.grounded = Math.max(0, this.grounded - dt * 2); return; }
    // deeper-water direction from the depth gradient
    const e = 2.5;
    const gx = ocean.depthAt(cx + e, cz) - ocean.depthAt(cx - e, cz), gz = ocean.depthAt(cx, cz + e) - ocean.depthAt(cx, cz - e);
    let nl = Math.hypot(gx, gz);
    let nx = gx / (nl || 1), nz = gz / (nl || 1);
    if (nl < 1e-4) { nx = this.pos.x - cx; nz = this.pos.z - cz; nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl; if (Math.abs(nx) + Math.abs(nz) < 0.5) { nx = -sh; nz = -ch; } }
    const vn = this.vel.x * nx + this.vel.z * nz; // + = toward deep water
    if (vn < 0) {
      const impact = -vn;
      this.vel.x -= nx * vn * 1.25; this.vel.z -= nz * vn * 1.25;
      if (impact > SEA.ground.minSpeed && this.groundCd <= 0) {
        this.groundCd = SEA.ground.cooldown;
        const dmg = (impact - SEA.ground.minSpeed) * SEA.ground.damage + 2;
        _v.set(cx, ocean.level + 0.3, cz);
        this.hit(dmg, _v, 'ground');
      }
    }
    const push = Math.min(worst * 1.6, 2.5) * dt * 4;
    this.pos.x += nx * push; this.pos.z += nz * push;
    this.u = this.vel.x * sh + this.vel.z * ch; this.v = this.vel.x * ch - this.vel.z * sh;
    this.u *= Math.exp(-2.5 * dt);
    this.grounded = Math.min(1, this.grounded + dt * 4);
  }

  /** capsule-vs-capsule: push apart, trade momentum, ram damage */
  static collide(a: Vessel, b: Vessel) {
    if (!a.alive && a.sinking > 0.5 || !b.alive && b.sinking > 0.5) return;
    const ra = a.beam * 0.46, rb = b.beam * 0.46;
    const dx0 = b.pos.x - a.pos.x, dz0 = b.pos.z - a.pos.z;
    const reach = (a.length + b.length) * 0.5 + 2;
    if (dx0 * dx0 + dz0 * dz0 > reach * reach) return;
    // closest points between the two keel segments
    const ha = a.length * 0.5 - ra * 0.6, hb = b.length * 0.5 - rb * 0.6;
    const ax = Math.sin(a.heading), az = Math.cos(a.heading), bx = Math.sin(b.heading), bz = Math.cos(b.heading);
    let s = 0, t = 0;
    for (let it = 0; it < 3; it++) {
      const qx = b.pos.x + bx * t - a.pos.x, qz = b.pos.z + bz * t - a.pos.z; s = clamp(qx * ax + qz * az, -ha, ha);
      const px = a.pos.x + ax * s - b.pos.x, pz = a.pos.z + az * s - b.pos.z; t = clamp(px * bx + pz * bz, -hb, hb);
    }
    const pax = a.pos.x + ax * s, paz = a.pos.z + az * s, pbx = b.pos.x + bx * t, pbz = b.pos.z + bz * t;
    let nx = pbx - pax, nz = pbz - paz; const d = Math.hypot(nx, nz) || 0.001; nx /= d; nz /= d;
    const pen = ra + rb - d;
    if (pen <= 0) return;
    const ma = a.hull.mass * (a.anchored ? 3 : 1), mb = b.hull.mass * (b.anchored ? 3 : 1), sum = ma + mb;
    a.pos.x -= nx * pen * (mb / sum); a.pos.z -= nz * pen * (mb / sum);
    b.pos.x += nx * pen * (ma / sum); b.pos.z += nz * pen * (ma / sum);
    const rv = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz; // < 0 closing
    if (rv < 0) {
      const j = -(1.25 * rv) / (1 / ma + 1 / mb);
      a.vel.x -= (j / ma) * nx; a.vel.z -= (j / ma) * nz; b.vel.x += (j / mb) * nx; b.vel.z += (j / mb) * nz;
      for (const V of [a, b]) { const sh = Math.sin(V.heading), ch = Math.cos(V.heading); V.u = V.vel.x * sh + V.vel.z * ch; V.v = V.vel.x * ch - V.vel.z * sh; }
      const closing = -rv;
      if (closing > SEA.ram.minSpeed && a.bumpCd <= 0 && b.bumpCd <= 0) {
        a.bumpCd = b.bumpCd = 1.0;
        _v2.set((pax + pbx) / 2, Math.max(a.y, b.y) + 0.6, (paz + pbz) / 2);
        const base = (closing - SEA.ram.minSpeed) * SEA.ram.damage + 4;
        a.hit(base * (mb / sum) * 2, _v2, 'ram', b);
        b.hit(base * (ma / sum) * 2, _v2, 'ram', a);
      }
    }
  }

  // ------------------------------------------------------------------------------------------------ damage
  /** hull damage at a world point; kind: 'ball' | 'ground' | 'ram' | 'fire' */
  hit(dmg: number, at: THREE.Vector3 | null, kind: string, from: Vessel | null = null) {
    if (this.sunk || this.sinking > 0) return;
    const floor = this.def?.minHp ? this.maxHp * this.def.minHp : 0;
    this.hp = Math.max(floor, this.hp - dmg);
    this.design.hp = Math.round(this.hp);
    this.lastHit = this.time; if (from) { this.lastHitBy = from; this.hostileTo.add(from); }
    if (at && kind !== 'fire') {
      // break the nearest rail at deck height, splinters
      const m = this.near;
      const lp = this.root.worldToLocal(_v.copy(at));
      if (m && lp.y > this.deckY - 0.8) {
        let best = -1, bd = 9;
        m.rails.forEach((r, i) => { if (r.broken) return; const dd = r.center.distanceToSquared(lp); if (dd < bd) { bd = dd; best = i; } });
        if (best >= 0 && (kind !== 'ground' || Math.random() < 0.4)) {
          const r = m.rails[best]; r.break();
          const dm = this.design.damage; if (!dm.railings.includes(r.i)) dm.railings.push(r.i);
        }
      }
      if (kind === 'ball' && Math.random() < 0.09 * (this.isPlayer ? 0.7 : 1) && this.fires.length < 3) this.ignite();
      this.refreshDamage();
    }
    this.onHit?.(this, dmg, kind);
    if (this.hp <= 0) this.startSinking();
    else if (this.def && !this.struck && this.hp <= this.maxHp * this.def.surrenderAt) this.struck = true;
  }

  /** a ball through the canvas */
  tearSails(k: number) {
    const dm = this.design.damage; dm.sails = Math.min(1, (dm.sails ?? 0) + k);
    this.refreshDamage();
  }

  private dmgQueued = false; private dmgReset = false;
  private dmgU: { value: number }[] | null = null;
  /** push design.damage into the models (sail holes, broken rails, scorch) at most once a frame */
  refreshDamage(reset = false) {
    if (reset) this.dmgReset = true;
    if (this.dmgQueued) return; this.dmgQueued = true;
    queueMicrotask(() => {
      this.dmgQueued = false;
      const d = this.design.damage;
      this.near?.setDamage(d); this.far.setDamage(d);
      // the scorch / wear tracks the hull too
      const wear = clamp((1 - this.hp / this.maxHp) * 0.9 + (d.sails ?? 0) * 0.15, 0, 1);
      if (!this.dmgU) {
        const set = new Set<{ value: number }>();
        for (const m of [this.near, this.far]) if (m) m.group.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.Material; const u = mm && !Array.isArray(mm) ? (mm.userData?.dmg as { value: number }) : null; if (u) set.add(u); });
        this.dmgU = [...set];
      }
      for (const u of this.dmgU) u.value = this.dmgReset ? wear : Math.max(u.value, wear);
      this.dmgReset = false;
    });
  }

  /** the shipwright's work: hull to at least `frac`; full = canvas, rails and scorch too */
  repair(frac: number) {
    if (!this.alive) return;
    this.hp = Math.max(this.hp, this.maxHp * Math.min(1, frac)); this.design.hp = Math.round(this.hp);
    if (frac >= 1) {
      const d = this.design.damage; d.sails = 0; d.railings = []; d.floors = []; d.flooded = []; d.missing = [];
      for (const f of this.fires) for (const e of f.e) e.stop();
      this.fires = []; d.fire = [];
    } else this.design.damage.sails = Math.min(this.design.damage.sails ?? 0, 1 - frac);
    this.struck = false;
    this.refreshDamage(true);
  }

  ignite() {
    const g = this.design.grid; const cell = Math.floor(Math.random() * g.w * g.l);
    const dm = this.design.damage; if (dm.fire.includes(cell)) return;
    dm.fire.push(cell);
    const m = this.near ?? this.far;
    const p = m.cellToLocal(cell % g.w, Math.floor(cell / g.w));
    const off = new THREE.Vector3(p.x, this.deckY + 0.25, p.z);
    const e: FxEmitter[] = [fx.emitter('fire', this.root, { offset: off, scale: 0.9 }), fx.emitter('smoke', this.root, { offset: off.clone().setY(off.y + 1.2), scale: 1.2, rate: 0.6 })];
    this.fires.push({ cell, t: 7 + Math.random() * 7, e });
    audio.sfx('fire_ignite', { pos: this.pos, vol: 0.8 });
  }

  private fireStep(dt: number) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      this.hp = Math.max(this.def?.minHp ? this.maxHp * this.def.minHp : 0, this.hp - 1.6 * dt);
      if (f.t <= 0) {
        for (const e of f.e) e.stop();
        this.fires.splice(i, 1);
        const dm = this.design.damage; dm.fire = dm.fire.filter((c) => c !== f.cell);
        audio.sfx('sizzle', { pos: this.pos, vol: 0.6 });
        this.refreshDamage();
      }
    }
    this.design.hp = Math.round(this.hp);
    if (this.hp <= 0) this.startSinking();
  }

  startSinking() {
    if (this.sinking > 0 || this.sunk) return;
    this.sinking = 0.001; this.struck = true;
    this.sinkSide = Math.random() < 0.5 ? 1 : -1;
    for (const f of this.fires) for (const e of f.e) e.stop();
    this.fires = [];
    this.smoke = fx.emitter('smoke', this.root, { offset: new THREE.Vector3(0, this.deckY + 1, 0), scale: 2, rate: 1 });
    _v.copy(this.pos).setY(this.y + this.deckY);
    fx.play('explosion', _v, { scale: 1.4, quiet: !this.isPlayer });
    fx.throwDebris('plank', _v, 14, { speed: 9, up: 7, scale: 1.2 });
    fx.throwDebris('chip', _v, 18, { speed: 7, up: 6 });
    audio.sfx('explosion_big', { pos: this.pos, vol: 1 });
    audio.sfx('wood_break', { pos: this.pos, vol: 1, delay: 0.25 });
  }

  private sinkStep(dt: number, ocean: Ocean) {
    this.sinking = Math.min(1, this.sinking + dt / 10);
    const s = this.sinking;
    this.u = damp(this.u, 0, 0.8, dt); this.v = damp(this.v, 0, 1, dt); this.r = damp(this.r, 0.04 * this.sinkSide, 0.5, dt);
    this.heading = wrapPi(this.heading + this.r * dt);
    this.vel.set(Math.sin(this.heading) * this.u, 0, Math.cos(this.heading) * this.u);
    this.pos.addScaledVector(this.vel, dt);
    ocean.hullPose(this.pos.x, this.pos.z, this.heading, this.length, this.beam, this.pose);
    const e = s * s;
    this.y = this.pose.y - e * (this.mastTop + this.draft + 3);
    this.pitch = damp(this.pitch, this.pose.pitch - 0.32 * s, 2, dt);
    this.roll = damp(this.roll, this.pose.roll + this.sinkSide * 0.55 * Math.min(1, s * 1.6), 2, dt);
    this.root.position.set(this.pos.x, this.y, this.pos.z);
    this.root.rotation.set(-this.pitch, this.heading, this.roll, 'YXZ');
    if (Math.random() < dt * 5 * (1 - s)) { _v.set(this.pos.x + (Math.random() - 0.5) * this.beam * 2, ocean.level + 0.2, this.pos.z + (Math.random() - 0.5) * this.length); fx.play('bubbles', _v, { duration: 0.8 }); }
    if (Math.random() < dt * 2.5 * (1 - s)) { _v.set(this.pos.x, ocean.level, this.pos.z); ocean.foam(_v, this.length * 0.6, 0.6); }
    if (s >= 1) {
      this.sunk = true; this.smoke?.stop(); this.smoke = null;
      this.root.visible = false;
      this.onSunk?.(this);
    }
  }

  /** visuals: sails trim, billow and flutter, lanterns, LOD by camera distance */
  updateVisual(dt: number, camPos: THREE.Vector3, night: number) {
    if (this.sunk) return;
    const d2 = this.pos.distanceToSquared(camPos);
    const L = SEA.lod.ship * (this.length > 18 ? 1.25 : 1);
    const want = this.isPlayer || d2 < L * L ? 'near' : 'far';
    if (want !== this.lod && (want === 'far' || d2 < (L * 0.92) ** 2 || this.isPlayer)) this.setLod(want);
    // sails: set fraction, billow by pressure, flutter when luffing
    this.sailOut.value = damp(this.sailOut.value, clamp(this.sail, 0, 1), 6, dt);
    if (this.nearSails) this.nearSails.castShadow = this.sailOut.value > 0.35;
    const w = ENV.uWind.value as THREE.Vector2, c = Math.cos(this.heading), s = Math.sin(this.heading);
    _w2.set(w.x * c - w.y * s, w.x * s + w.y * c);
    const strength = clamp((w.length() / 12) * (1 - this.luff * 0.92) * (0.35 + 0.65 * this.drive), 0.02, 1);
    const m = this.model;
    m.setWind(_w2, strength);
    m.update(dt, night);
  }

  dispose() {
    for (const f of this.fires) for (const e of f.e) e.stop();
    this.smoke?.stop();
    this.near?.dispose(); this.far.dispose();
    this.root.removeFromParent();
  }
}
void _q;
