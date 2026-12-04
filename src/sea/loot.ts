// Flotsam: crates, barrels and the odd sea chest bobbing where a ship went down (real props floated by the ocean).
// Sail over them to scoop the cargo aboard; they glint so you can find them, and sink after a couple of minutes.
import * as THREE from 'three';
import { prop } from '../gfx/props';
import type { Ocean, Floater } from '../gfx/ocean';
import { fx } from '../gfx/fx';
import { ENV } from '../gfx/sky';
import { audio } from '../core/audio';
import { G, invAdd, addGold } from '../core/state';
import { ITEMS } from '../data/items';
import { SEA } from '../data/sea';
import { toast } from '../ui';
import type { Vessel } from './vessel';

interface Bob { obj: THREE.Object3D; fl: Floater; item: string | null; qty: number; gold: number; t: number; glint: number }

export class Flotsam {
  items: Bob[] = [];
  onScoop: ((what: string) => void) | null = null;
  constructor(readonly scene: THREE.Scene, readonly ocean: Ocean) {}

  /** scatter a ship's cargo + purse round a point */
  spawn(at: THREE.Vector3, cargo: { id: string; qty: number }[], gold: number) {
    const drops: { kind: string; item: string | null; qty: number; gold: number }[] = [];
    for (const c of cargo) for (let i = 0; i < c.qty; i++) drops.push({ kind: Math.random() < 0.5 ? 'crate' : 'barrel', item: c.id, qty: 1, gold: 0 });
    if (gold > 0) drops.push({ kind: 'chest', item: null, qty: 0, gold });
    drops.slice(0, 12).forEach((d, i) => {
      let o: THREE.Object3D;
      try { o = prop(d.kind, { seed: i + 3 }); } catch { return; }
      o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) { me.castShadow = true; me.receiveShadow = true; } });
      const a = (i / Math.max(1, drops.length)) * Math.PI * 2 + Math.random(), r = 3 + Math.random() * 9;
      o.position.set(at.x + Math.sin(a) * r, this.ocean.level + 1.5, at.z + Math.cos(a) * r);
      o.rotation.y = Math.random() * 6;
      this.scene.add(o);
      const fl = this.ocean.float(o, { radius: d.kind === 'chest' ? 0.5 : 0.45, draft: d.kind === 'chest' ? 0.3 : 0.22, windage: 0.3, spin: 0.2, foam: 1 });
      this.items.push({ obj: o, fl, item: d.item, qty: d.qty, gold: d.gold, t: 150 + Math.random() * 40, glint: Math.random() });
    });
  }

  update(dt: number, player: Vessel) {
    const reach = player.beam * 0.5 + SEA.scoop;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i];
      b.t -= dt; b.glint -= dt;
      const p = b.obj.position;
      if (b.glint <= 0) { b.glint = 1.2 + Math.random(); fx.sprite('glint', p.clone().setY(p.y + 0.8), { scale: 1.3 }); }
      // near the hull (on the plan, not just the centre)
      let hitShip = false;
      if (player.alive) {
        const dx = p.x - player.pos.x, dz = p.z - player.pos.z;
        const sh = Math.sin(player.heading), ch = Math.cos(player.heading);
        const lz = dx * sh + dz * ch, lx = dx * ch - dz * sh;
        hitShip = Math.abs(lz) < player.length * 0.55 + 1 && Math.abs(lx) < reach;
      }
      if (hitShip) { this.scoop(b); this.remove(i); continue; }
      if (b.t <= 0) { b.fl.draft = (b.fl.draft ?? 0.2) + dt * 0.4; if (b.t < -4) this.remove(i); }
    }
  }

  private scoop(b: Bob) {
    if (b.item) {
      invAdd(b.item, b.qty, 'cargo');
      const def = ITEMS[b.item];
      toast(`Hauled aboard: ${def?.name ?? b.item}`, 'good', { icon: 'cargo', sub: def ? `worth ${def.value} G at market` : undefined });
      audio.sfx('chest_open', { vol: 0.6 });
      this.onScoop?.(def?.name ?? b.item);
    } else if (b.gold) {
      addGold(b.gold);
      toast(`A sea chest: +${b.gold} G`, 'gold', { icon: 'chest' });
      audio.sfx('coins_big', { vol: 0.8 });
      if (G) G.stats.treasure = (G.stats.treasure ?? 0) + 1;
      this.onScoop?.('gold');
    }
    fx.play('splash_small', b.obj.position, { scale: 0.6, quiet: true });
  }

  private remove(i: number) {
    const b = this.items[i];
    b.fl.remove(); b.obj.removeFromParent();
    this.items.splice(i, 1);
  }

  /** nearest bobbing item (for the compass tape) */
  nearest(p: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, bd = 260 * 260;
    for (const b of this.items) { const d = b.obj.position.distanceToSquared(p); if (d < bd) { bd = d; best = b.obj.position; } }
    return best;
  }

  clear() { while (this.items.length) this.remove(this.items.length - 1); }
}
void ENV;
