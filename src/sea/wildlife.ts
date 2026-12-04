// Sea life round the ship: lanternray flocks skimming the swell at dusk and through the night (glowing), gulliaths
// wheeling over cliffy islands and buzzing the masts, barnacows grazing the shallows. Spawned near the player,
// recycled when left behind.
import * as THREE from 'three';
import { buildCreature, preloadCreatures, type Creature } from '../chars/creatures';
import type { Ocean } from '../gfx/ocean';
import { ENV } from '../gfx/sky';
import { audio } from '../core/audio';
import { SEA_WILDLIFE } from '../data/sea';
import { ISLAND } from '../data/islands';
import type { Vessel } from './vessel';

interface Beast { c: Creature; kind: 'lanternray' | 'gulliath' | 'barnacow'; a: number; r: number; h: number; sp: number; ph: number; cx: number; cz: number; t: number; dive: number; prev: THREE.Vector3; vel: THREE.Vector3 }

const _v = new THREE.Vector3();
const rr = (a: number, b: number) => a + Math.random() * (b - a);

export class Wildlife {
  private beasts: Beast[] = [];
  private ready = false;
  private flock = { on: false, cx: 0, cz: 0 };
  private roost: string | null = null;
  private herd: { id: string | null; x: number; z: number } = { id: null, x: 0, z: 0 };
  private cool = 0;

  constructor(readonly scene: THREE.Scene, readonly ocean: Ocean) {
    preloadCreatures(['lanternray', 'gulliath', 'barnacow', 'woolwyrm']).then(() => { this.ready = true; }).catch(() => { this.ready = true; });
  }

  private add(kind: Beast['kind'], cx: number, cz: number, o: Partial<Beast>) {
    let c: Creature;
    try { c = buildCreature(kind, { shadows: kind !== 'lanternray' }); } catch (e) { console.warn('[sea] creature', kind, e); return; }
    if (kind !== 'barnacow') c.setFlying(true);
    this.scene.add(c.root);
    c.root.traverse((x) => ENV.noReflect.add(x));
    const b: Beast = { c, kind, a: Math.random() * Math.PI * 2, r: 20, h: 2, sp: 0.3, ph: Math.random() * 10, cx, cz, t: 0, dive: 0, prev: new THREE.Vector3(), vel: new THREE.Vector3(), ...o };
    this.beasts.push(b);
  }
  private drop(kind: Beast['kind']) {
    for (let i = this.beasts.length - 1; i >= 0; i--) { const b = this.beasts[i]; if (b.kind !== kind) continue; b.c.root.removeFromParent(); b.c.dispose(); this.beasts.splice(i, 1); }
  }

  update(dt: number, hour: number, player: Vessel, night: number) {
    if (!this.ready) return;
    this.cool -= dt;
    const px = player.pos.x, pz = player.pos.z;
    // ---- lanternrays: dusk into night
    const L = SEA_WILDLIFE.lanternray;
    const dusk = hour >= L.from || hour < L.to;
    const fx = px + Math.sin(player.heading) * 70, fz = pz + Math.cos(player.heading) * 70;
    if (dusk && !this.flock.on && this.cool <= 0) {
      this.flock = { on: true, cx: fx, cz: fz };
      const n = Math.round(rr(L.n[0], L.n[1]));
      for (let i = 0; i < n; i++) this.add('lanternray', fx, fz, { r: rr(10, 34), h: rr(1.2, 4.5), sp: rr(0.18, 0.32) * (Math.random() < 0.5 ? 1 : -1) });
      audio.sfx('bird', { vol: 0.3, pos: _v.set(fx, 2, fz) });
    } else if (this.flock.on && (!dusk || Math.hypot(this.flock.cx - px, this.flock.cz - pz) > 260)) {
      if (!dusk) { this.drop('lanternray'); this.flock.on = false; this.cool = 30; }
      else { this.flock.cx = fx; this.flock.cz = fz; } // the flock catches up
    }
    if (this.flock.on) { // the flock drifts along with the ship
      this.flock.cx += (fx - this.flock.cx) * Math.min(1, dt * 0.08); this.flock.cz += (fz - this.flock.cz) * Math.min(1, dt * 0.08);
    }
    // ---- gulliaths over cliffy islands
    const G2 = SEA_WILDLIFE.gulliath;
    let roost: string | null = null;
    for (const id of G2.islands) { const d = ISLAND[id]; if (d && Math.hypot(d.x - px, d.z - pz) - d.radius < G2.near) { roost = id; break; } }
    if (roost !== this.roost) {
      this.drop('gulliath'); this.roost = roost;
      if (roost) { const d = ISLAND[roost]; const n = Math.round(rr(G2.n[0], G2.n[1])); for (let i = 0; i < n; i++) this.add('gulliath', d.x, d.z, { r: d.radius + rr(10, 40), h: rr(22, 38), sp: rr(0.1, 0.16) }); }
    }
    // ---- barnacows in the shallows of the nearest island
    const B = SEA_WILDLIFE.barnacow;
    let near: string | null = null, nd = 1e9;
    for (const id in ISLAND) { const d = ISLAND[id]; const dd = Math.hypot(d.x - px, d.z - pz) - d.radius; if (dd < nd) { nd = dd; near = id; } }
    const want = nd < B.near ? near : null;
    if (want !== this.herd.id) {
      this.drop('barnacow'); this.herd.id = want;
      if (want) {
        const d = ISLAND[want];
        // march out from the island centre until the water is grazing-deep
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2 + Math.atan2(px - d.x, pz - d.z);
          let found = false;
          for (let r = d.radius * 0.5; r < d.radius * 2.4; r += 3) {
            const x = d.x + Math.sin(a) * r, z = d.z + Math.cos(a) * r, dep = this.ocean.depthAt(x, z);
            if (dep >= B.depth[0] && dep <= B.depth[1]) { this.herd.x = x; this.herd.z = z; found = true; break; }
          }
          if (found) break;
        }
        const n = Math.round(rr(B.n[0], B.n[1]));
        for (let i = 0; i < n; i++) this.add('barnacow', this.herd.x, this.herd.z, { r: rr(4, 9), h: 0, sp: rr(0.05, 0.09) * (i % 2 ? 1 : -1) });
      }
    }
    // ---- move them
    for (const b of this.beasts) {
      b.t += dt; b.prev.copy(b.c.root.position);
      if (b.kind === 'lanternray') {
        b.cx = this.flock.cx; b.cz = this.flock.cz;
        b.a += b.sp * dt;
        const x = b.cx + Math.sin(b.a) * b.r + Math.sin(b.t * 0.3 + b.ph) * 4, z = b.cz + Math.cos(b.a) * b.r;
        const wy = this.ocean.heightAt(x, z);
        b.c.root.position.set(x, wy + b.h + Math.sin(b.t * 1.3 + b.ph) * 0.6, z);
        b.c.glow(0.4 + night * 1.6);
        if (Math.random() < dt * 0.04) b.c.play('flash');
      } else if (b.kind === 'gulliath') {
        b.a += b.sp * dt;
        let x = b.cx + Math.sin(b.a) * b.r, z = b.cz + Math.cos(b.a) * b.r, y = b.h + Math.sin(b.t * 0.7 + b.ph) * 3;
        // now and then one buzzes the ship's masts
        if (b.dive <= 0 && Math.random() < dt * 0.012 && player.pos.distanceTo(_v.set(x, 0, z)) < 260) { b.dive = 6; audio.sfx('gull', { pos: _v.set(x, y, z), vol: 0.9 }); }
        if (b.dive > 0) {
          b.dive -= dt; const k = Math.sin((1 - b.dive / 6) * Math.PI);
          x += (player.pos.x - x) * k; z += (player.pos.z - z) * k; y += (player.mastTop + 4 - y) * k;
        }
        b.c.root.position.set(x, y, z);
      } else {
        b.a += b.sp * dt;
        const x = b.cx + Math.sin(b.a) * b.r, z = b.cz + Math.cos(b.a) * b.r;
        b.c.root.position.set(x, this.ocean.heightAt(x, z) - 0.5, z);
        if (Math.random() < dt * 0.05) { _v.set(x, this.ocean.heightAt(x, z) + 0.6, z); this.ocean.foam(_v, 2.5, 0.5); }
      }
      // face the way they move
      b.vel.subVectors(b.c.root.position, b.prev).divideScalar(Math.max(dt, 1e-3));
      if (b.vel.x * b.vel.x + b.vel.z * b.vel.z > 0.01) b.c.root.rotation.y = Math.atan2(b.vel.x, b.vel.z);
      b.c.update(dt, { velocity: b.vel, inWater: b.kind === 'barnacow' });
    }
  }

  clear() { for (const b of this.beasts) { b.c.root.removeFromParent(); b.c.dispose(); } this.beasts = []; this.flock.on = false; this.roost = null; this.herd.id = null; }
}
