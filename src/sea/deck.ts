// Crews on deck: the captain at the helm, the crew at the guns / mast / galley (Limbo HumanRig characters riding the
// hull), Dumpling asleep amidships; enemy decks get marines / pirates / merchant hands and their captain (Hesper,
// Rook). They work: haul when the sails change, run shot to the guns while reloading, cheer hits, point at sails,
// patch damage, panic at fires, doze at night. Barks are parchment speech slips pinned over their heads.
import * as THREE from 'three';
import { buildCharacter, type Character } from '../chars/character';
import { buildCreature, type Creature } from '../chars/creatures';
import { HESPER_VANE, ROOK_MARROWBY, marineGrunt, pirateLook, randomTownsfolk } from '../chars/presets';
import { ENV } from '../gfx/sky';
import { G } from '../core/state';
import { h, ui } from '../ui';
import type { CharLook, CrewMember } from '../data/types';
import type { Vessel } from './vessel';

type Role = 'helm' | 'gun' | 'rig' | 'cook' | 'deck';
interface Hand { c: Character; role: Role; side: number; home: THREE.Vector3; face: number; anim: string; t: number; member: CrewMember | null; name: string }

const _v = new THREE.Vector3(), _p = new THREE.Vector3();
let barkLayer: HTMLElement | null = null;

export class DeckCrew {
  hands: Hand[] = [];
  pet: Creature | null = null;
  private petAnim = '';
  private petT = 3;
  private barks: { el: HTMLElement; who: Hand; t: number }[] = [];
  built = false;
  /** event pulses read by update */
  firing = 0; hurt = 0; cheer = 0; point = 0;

  constructor(readonly v: Vessel, readonly kind: 'player' | 'marine' | 'pirate' | 'merchant', readonly captain?: string) {}

  /** cells of a part kind on the ship (local positions on the deck) */
  private parts(kind: string) {
    const out: THREE.Object3D[] = [];
    const m = this.v.near ?? this.v.far;
    for (const o of m.partObjects.values()) if (o.userData.part === kind) out.push(o);
    return out;
  }

  build() {
    if (this.built) return; this.built = true;
    const m = this.v.ensureNear();
    const helm = this.parts('helm')[0];
    const guns = [...this.parts('cannon'), ...this.parts('long_nine'), ...this.parts('swivel')];
    const mast = this.parts('mast');
    const galley = this.parts('kitchen')[0];
    const spots: { role: Role; p: THREE.Vector3; face: number; side: number }[] = [];
    const deck = (o: THREE.Object3D, dx = 0, dz = 0) => new THREE.Vector3(o.position.x + dx, this.v.deckY + 0.02, o.position.z + dz);
    if (helm) spots.push({ role: 'helm', p: deck(helm, 0, -0.9), face: 0, side: 0 });
    for (const g of guns.slice(0, 4)) { const s = g.position.x >= 0 ? 1 : -1; spots.push({ role: 'gun', p: deck(g, -s * 0.9, 0.3), face: s * Math.PI / 2, side: s }); }
    if (mast[0]) spots.push({ role: 'rig', p: deck(mast[0], 0.7, -0.6), face: Math.PI * 0.8, side: 0 });
    if (galley) spots.push({ role: 'cook', p: deck(galley, 0, -0.8), face: 0, side: 0 });
    if (mast[1]) spots.push({ role: 'rig', p: deck(mast[1], -0.7, 0.6), face: -Math.PI * 0.3, side: 0 });
    // who stands where
    const looks: { look: CharLook; personality: string; member: CrewMember | null; name: string }[] = [];
    if (this.kind === 'player' && G) {
      looks.push({ look: G.captain.look, personality: 'proud', member: G.captain, name: G.captain.name });
      for (const c of G.crew.filter((x) => !x.dead)) looks.push({ look: c.look, personality: c.personality || '', member: c, name: c.name });
    } else {
      const n = Math.min(spots.length, this.v.length > 18 ? 5 : 4);
      for (let i = 0; i < n; i++) {
        let look: CharLook;
        if (i === 0 && this.captain === 'hesper') look = HESPER_VANE;
        else if (i === 0 && this.captain === 'rook') look = ROOK_MARROWBY;
        else look = this.kind === 'marine' ? marineGrunt(this.v.id * 7 + i) : this.kind === 'pirate' ? pirateLook(this.v.id * 5 + i) : randomTownsfolk(this.v.id * 3 + i);
        looks.push({ look, personality: i === 0 ? 'proud' : this.kind === 'marine' ? 'guard' : 'lazy', member: null, name: '' });
      }
    }
    const n = Math.min(looks.length, spots.length, 6);
    for (let i = 0; i < n; i++) {
      const L = looks[i], S = spots[i];
      try {
        const c = buildCharacter(L.look, { personality: L.personality, detail: 1, shadows: true, weapon: null });
        c.root.position.copy(S.p); c.root.rotation.y = S.face;
        this.v.root.add(c.root); // ride the vessel root (not a LOD model)
        c.root.traverse((o) => ENV.noReflect.add(o));
        this.hands.push({ c, role: S.role, side: S.side, home: S.p.clone(), face: S.face, anim: '', t: Math.random() * 3, member: L.member, name: L.name });
      } catch (e) { console.warn('[sea] deck hand', e); }
    }
    // Dumpling naps amidships
    if (this.kind === 'player' && G?.companions?.some((a) => a.def === 'woolwyrm')) {
      try {
        const d = buildCreature('woolwyrm', { shadows: true });
        const st = this.parts('storage')[0] ?? this.parts('hammocks')[0];
        d.root.position.set(st ? st.position.x : 0, this.v.deckY + 0.02, st ? st.position.z : -this.v.length * 0.15);
        d.root.rotation.y = Math.PI * 0.6;
        this.v.root.add(d.root);
        d.root.traverse((o) => ENV.noReflect.add(o));
        this.pet = d; d.play('sleep', { loop: true }); this.petAnim = 'sleep';
      } catch (e) { console.warn('[sea] dumpling', e); }
    }
  }

  private play(hd: Hand, anim: string, loop = true) { if (hd.anim === anim) return; hd.anim = anim; hd.c.play(anim, { loop }); }

  update(dt: number, cam: THREE.Camera, s: { night: number; storm: number }) {
    if (!this.built) return;
    const v = this.v;
    const hullFrac = v.hp / v.maxHp, fire = v.fires.length > 0, sailMoving = Math.abs(v.sailSet - v.sail) > 0.04 && !v.struck, anchored = v.anchored;
    this.firing = Math.max(0, this.firing - dt); this.hurt = Math.max(0, this.hurt - dt); this.cheer = Math.max(0, this.cheer - dt); this.point = Math.max(0, this.point - dt);
    for (const hd of this.hands) {
      hd.t -= dt;
      let want = 'idle';
      if (hd.role === 'helm') want = this.point > 0 ? 'point' : 'idle';
      else if (this.cheer > 0) want = 'cheer';
      else if (fire) want = 'panic';
      else if (v.struck) want = this.kind === 'player' ? 'idle' : 'kneel';
      else if (hd.role === 'gun') want = hd.side && v.reload[hd.side as 1 | -1] > 0 ? 'carry' : this.firing > 0 ? 'point' : hullFrac < 0.5 ? 'repair' : 'idle';
      else if (hd.role === 'rig') want = sailMoving ? 'climb' : s.storm > 0.6 ? 'panic' : s.night > 0.7 ? 'sit_idle' : 'idle';
      else if (hd.role === 'cook') want = hullFrac < 0.4 ? 'repair' : anchored || s.night > 0.6 ? 'cook' : 'idle';
      if (hd.anim !== want && (hd.t <= 0 || want === 'cheer' || want === 'panic')) { this.play(hd, want); hd.t = 1.5 + Math.random() * 2; }
      hd.c.update(dt, { velocity: null });
    }
    if (this.pet) {
      this.petT -= dt;
      if (this.petT <= 0) {
        this.petT = 5 + Math.random() * 8;
        const want = this.cheer > 0 ? 'belch' : s.night > 0.6 || Math.random() < 0.6 ? 'sleep' : 'eat';
        if (want !== this.petAnim || want === 'belch') { this.petAnim = want; this.pet.play(want, { loop: want !== 'belch' }); }
      }
      this.pet.update(dt, {});
    }
    // barks follow their speaker
    for (let i = this.barks.length - 1; i >= 0; i--) {
      const b = this.barks[i]; b.t -= dt;
      if (b.t <= 0) { b.el.remove(); this.barks.splice(i, 1); continue; }
      b.who.c.root.getWorldPosition(_v); _v.y += 2.3;
      _p.copy(_v).project(cam);
      const vis = _p.z < 1 && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1;
      b.el.style.display = vis ? '' : 'none';
      if (vis) b.el.style.transform = `translate(${((_p.x + 1) / 2 * ui.width).toFixed(0)}px, ${((1 - _p.y) / 2 * ui.height).toFixed(0)}px) translate(-50%, -100%)`;
    }
  }

  /** a short line over a crew member's head (non-blocking) */
  bark(text: string, role?: Role) {
    if (!this.hands.length) return;
    const pool = role ? this.hands.filter((x) => x.role === role) : this.hands.filter((x) => x.role !== 'helm');
    const who = (pool.length ? pool : this.hands)[Math.floor(Math.random() * (pool.length || this.hands.length))];
    if (this.barks.some((b) => b.who === who)) return;
    barkLayer ??= ui.layer('hud');
    const el = h('div', 'sea-bark', barkLayer, (who.name && this.kind === 'player' ? who.name + ': ' : '') + text);
    el.style.left = '0'; el.style.top = '0';
    this.barks.push({ el, who, t: 3.2 });
  }

  /** a line from a named crew member (by CrewMember id); false when they are not aboard */
  barkBy(memberId: string, text: string) {
    const who = this.hands.find((x) => x.member && (x.member.id === memberId || (x.member as { template?: string }).template === memberId));
    if (!who || this.barks.some((b) => b.who === who)) return false;
    barkLayer ??= ui.layer('hud');
    const el = h('div', 'sea-bark', barkLayer, who.name + ': ' + text);
    el.style.left = '0'; el.style.top = '0';
    this.barks.push({ el, who, t: 3.6 });
    return true;
  }

  clearBarks() { for (const b of this.barks) b.el.remove(); this.barks = []; }

  /** hide / show (far LOD) */
  visible(on: boolean) { for (const hd of this.hands) hd.c.root.visible = on; if (this.pet) this.pet.root.visible = on; }

  dispose() {
    for (const hd of this.hands) { hd.c.root.removeFromParent(); hd.c.dispose(); }
    this.hands = [];
    if (this.pet) { this.pet.root.removeFromParent(); this.pet.dispose(); this.pet = null; }
    for (const b of this.barks) b.el.remove(); this.barks = [];
    this.built = false;
  }
}
