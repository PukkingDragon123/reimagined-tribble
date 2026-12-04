// Dev stage for characters (CHARS): line-ups on a sunlit ship's deck (the game's sky, sun, shadows and IBL).
//   #dev=charlab&show=crew|races|npcs|town|creatures|anims|idles|weapons|portraits|one|king
//   show=king: the Ledger King's void entity seated in the air (&clip=idle|write|gaze_down|rewind|tear_page)
//   extra: &anim=<id> (play on everyone) &char=<crewId|preset> (show=one / anims / weapons) &t=<sec> (freeze time)
//          &cam=yaw,pitch,dist[,tx,ty,tz] &walk=<m/s> (walk on the spot) &expr=<expression> &spin=1 &time=<hour>
//          &atlas=1 (the first character's painted page) &detail=1|2 (texture page) &list=a,b,c (show=anims)
//          &pers=<personality> (everyone) &weapon=<id|none> (everyone) &frame=head (show=one: head close-up)
//          &portraits=1 (a strip of portrait() renders) &psize=<px> &ppose=head|bust|full|<anim> &pexpr=<expression>
//          &hat=<id|none> &hair=<style> &beard=<style> (look overrides, everyone)
// Mouse: LMB drag orbit, wheel zoom. Keys: 1-9 play anims on all, Space cycles every anim, P portraits strip.
// Pad: RS orbit, LT/RT zoom, A next anim.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { el } from '../../core/util';
import { input } from '../../core/input';
import { CAPTAIN_LOOK, CREW_POOL } from '../../data/crew';
import type { CharLook } from '../../data/types';
import { createSky, type Sky } from '../../gfx/sky';
import { Character } from '../../chars/character';
import { ANIM_LIST, PERSONALITY_IDLE } from '../../chars/anims';
import { WEAPON_IDS } from '../../chars/weapons';
import { PRESETS, randomTownsfolk, raceLineup } from '../../chars/presets';
import { buildCreature, CREATURE_IDS, type Creature } from '../../chars/creatures';
import { portrait } from '../../chars/portrait';
import { buildVoidKing, type VoidKing } from '../../chars/voidKing';

export const MODE_ID = 'charlab';

interface Actor { obj: Character | Creature; label: HTMLElement; name: string }
interface Item { look?: CharLook; creature?: string; name: string; personality?: string; weapon?: string | null; anim?: string }

/** crew personalities (the prose in data/crew.ts, as idle styles) */
const CREW_IDLE: Record<string, string> = { pim: 'nervous', gorrumble: 'lazy', shellby: 'cocky', bristlebarr: 'proud', kestrel: 'aloof', tinny: 'robot', mags: 'sly', noor: 'serious' };
const KEYS = ['attack_slash', 'attack_heavy', 'flurry', 'shoot', 'throw', 'dodge', 'hit', 'knockdown', 'cheer'];

class CharLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 600);
  root!: HTMLElement;
  sky!: Sky;
  actors: Actor[] = [];
  yaw = 0.42; pitch = 0.22; dist = 16; target = new THREE.Vector3(0, 1.1, 0);
  freeze = -1; spin = false; t = 0; walk = 0;
  animIdx = 0;
  private drag = false; private last = { x: 0, y: 0 };
  private onDown = (e: MouseEvent) => { this.drag = true; this.last = { x: e.clientX, y: e.clientY }; };
  private onUp = () => { this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag) return; this.yaw -= (e.clientX - this.last.x) * 0.006; this.pitch = Math.max(-0.1, Math.min(1.4, this.pitch + (e.clientY - this.last.y) * 0.004)); this.last = { x: e.clientX, y: e.clientY }; };
  private onWheel = (e: WheelEvent) => { this.dist = Math.max(1.2, Math.min(120, this.dist * (1 + Math.sign(e.deltaY) * 0.08))); };
  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space') this.nextAnim();
    if (e.code === 'KeyP') this.portraits();
    const n = parseInt(e.key, 10); if (n >= 1 && n <= 9) this.playAll(KEYS[n - 1]);
  };
  private items: Item[] = [];

  async enter(p: Record<string, string> = {}) {
    this.scene.clear(); this.actors = [];
    this.root = el('div', 'charlab', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:5;';
    this.stage(p);
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove); addEventListener('wheel', this.onWheel); addEventListener('keydown', this.onKey);
    const show = p.show || 'crew';
    this.freeze = p.t != null ? +p.t : -1; this.spin = p.spin === '1'; this.walk = p.walk ? +p.walk : 0;
    const list: Item[] = [];
    const pick = (id?: string) => (id ? (id === 'captain' ? CAPTAIN_LOOK : CREW_POOL.find((c) => c.id === id)?.look ?? PRESETS[id]?.look) : undefined);
    if (show === 'crew' || show === 'portraits') {
      list.push({ look: CAPTAIN_LOOK, name: 'Captain', personality: 'cocky' });
      for (const c of CREW_POOL) list.push({ look: c.look, name: c.name.split(' ')[0], personality: CREW_IDLE[c.id] ?? '' });
    } else if (show === 'races') {
      for (const r of raceLineup(+(p.seed || 1))) list.push({ look: r.look, name: r.name });
    } else if (show === 'npcs') {
      for (const k of Object.keys(PRESETS)) list.push({ look: PRESETS[k].look, name: PRESETS[k].name, personality: PRESETS[k].personality });
    } else if (show === 'town') {
      for (let i = 0; i < 25; i++) { const l = randomTownsfolk(+(p.seed || 7) + i); list.push({ look: l, name: l.race }); }
    } else if (show === 'creatures') {
      for (const id of CREATURE_IDS) list.push({ creature: id, name: id });
    } else if (show === 'one') {
      const id = p.char || 'captain';
      const look = pick(id);
      if (look) list.push({ look, name: PRESETS[id]?.name ?? CREW_POOL.find((c) => c.id === id)?.name ?? id, personality: PRESETS[id]?.personality ?? CREW_IDLE[id] }); else list.push({ creature: id, name: id });
    } else if (show === 'anims') {
      const look = pick(p.char) ?? CAPTAIN_LOOK;
      const anims = (p.list || 'idle,walk,run,attack_slash,attack_heavy,flurry,shoot,block,dodge,hit,stagger,knockdown,cheer,laugh,point,rally,talk,carry,sit,sleep').split(',');
      for (const a of anims) list.push({ look, name: a, anim: a, personality: '' });
    } else if (show === 'idles') {
      const look = pick(p.char) ?? CAPTAIN_LOOK;
      for (const k of Object.keys(PERSONALITY_IDLE)) list.push({ look, name: k, personality: k });
    } else if (show === 'weapons') {
      const look = pick(p.char) ?? CAPTAIN_LOOK;
      for (const w of WEAPON_IDS) list.push({ look, name: w, weapon: w, personality: '', anim: p.anim || 'aim' });
    }
    this.items = list;
    const n = list.length;
    const grid = show === 'anims' || show === 'town' || show === 'weapons' || show === 'idles';
    const spacing = show === 'creatures' ? 3.2 : grid ? 2.1 : 1.6;
    const cols = grid ? Math.ceil(Math.sqrt(n * 1.8)) : n;
    const detail = (p.detail ? +p.detail : show === 'town' ? 1 : 2) as 1 | 2;
    let x = 0;
    list.forEach((it, i) => {
      let obj: Character | Creature;
      if (it.creature) obj = buildCreature(it.creature);
      else {
        const lk: CharLook = { ...it.look! };
        if (p.hat) lk.hat = p.hat;
        if (p.hair) lk.hair = p.hair;
        if (p.beard) lk.beard = p.beard;
        obj = new Character(lk, { personality: p.pers != null ? p.pers : it.personality, seed: i * 31 + 7, detail, weapon: p.weapon != null ? (p.weapon === 'none' ? null : p.weapon) : it.weapon });
      }
      const col = i % cols, row = Math.floor(i / cols);
      const r = (obj as Character).radius ?? 0.5;
      const w = Math.max(spacing, r * 3.4);
      if (grid) obj.root.position.set((col - (cols - 1) / 2) * spacing * 1.25, 0, -row * spacing * 1.5);
      else { obj.root.position.set(x + w / 2, 0, 0); x += w; }
      this.scene.add(obj.root);
      const label = el('div', '', this.root, it.name);
      label.style.cssText = 'position:absolute;transform:translate(-50%,0);font-family:var(--font-title);font-size:18px;color:#f6e7c8;text-shadow:0 2px 0 #2a1a10,0 0 6px #000;white-space:nowrap;';
      this.actors.push({ obj, label, name: it.name });
      if (it.anim) obj.play(it.anim, { loop: true });
    });
    if (!grid) for (const a of this.actors) a.obj.root.position.x -= x / 2;
    if (p.anim && show !== 'weapons') this.playAll(p.anim);
    if (p.expr) for (const a of this.actors) (a.obj as Character).setExpression?.(p.expr);
    const span = grid ? cols * spacing * 1.25 : x;
    const tallest = Math.max(1.8, ...this.actors.map((a) => (a.obj as Character).height ?? 1.8));
    this.dist = Math.max(6, span * 1.25, tallest * 2.4);
    this.target.set(0, Math.min(tallest * 0.5, 1.6), 0);
    if (show === 'one') {
      const ch = this.actors[0].obj as Character, h = ch.height ?? 1.8;
      this.dist = Math.max(3.2, h * 2.3); this.target.set(0, h * 0.55, 0);
      // &frame=head: a close-up of the head (race features, faces)
      if (p.frame === 'head' && ch.spec) { const k = ch.spec.scale; this.dist = 1.15 * k; this.target.set(0, h - 0.16 * k, 0); this.yaw = 0.55; this.pitch = 0.08; }
    }
    if (grid) this.target.set(0, 0.9, -Math.floor((n - 1) / cols) * spacing * 0.75);
    if (p.cam) { const [y, pi, d, tx, ty, tz] = p.cam.split(',').map(Number); this.yaw = y; this.pitch = pi; this.dist = d; if (tx != null && !isNaN(tx)) this.target.set(tx, ty, tz); }
    this.sky.setFocus(this.target, Math.max(12, span * 0.8));
    if (show === 'portraits' || p.portraits === '1') this.portraits(p);
    if (show === 'king') {
      this.target.set(0, 1.45, 0); this.dist = 5.2;
      if (p.cam) { const [y, pi, d, tx, ty, tz] = p.cam.split(',').map(Number); this.yaw = y; this.pitch = pi; this.dist = d; if (tx != null && !isNaN(tx)) this.target.set(tx, ty, tz); }
      buildVoidKing().then((k) => {
        this.king = k; this.scene.add(k.root); k.seat(0.62);
        if (p.clip) k.play(p.clip);
        // &t=<sec>: run the clip that far
        if (this.freeze > 0) for (let t = 0; t < this.freeze; t += 1 / 30) k.update(1 / 30);
      });
    }
    if (p.atlas === '1' && this.actors[0]) this.showAtlas(this.actors[0].obj as Character, +(p.atlas_px || 512));
    (window as unknown as Record<string, unknown>).__charlab = this;
  }

  /** the painted page of a character (Limbo's texture, at its native size) */
  showAtlas(ch: Character, px: number) {
    const S = ch.rig.pageSize, d = ch.rig.pageData;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const img = new ImageData(S, S); img.data.set(d.subarray(0, S * S * 4));
    c.getContext('2d')!.putImageData(img, 0, 0);
    c.style.cssText = `position:absolute;right:8px;top:8px;width:${px}px;image-rendering:pixelated;border:2px solid #000;background:#333;`;
    this.root.appendChild(c);
  }

  portraits(p: Record<string, string> = {}) {
    const bar = el('div', '', this.root);
    bar.style.cssText = 'position:absolute;left:8px;bottom:8px;display:flex;flex-wrap:wrap;gap:6px;';
    const size = p.psize ? +p.psize : 160;
    for (const it of this.items) {
      if (!it.look) continue;
      const c = portrait(it.look, { pose: p.ppose || 'bust', expression: p.pexpr || 'happy', size });
      c.style.cssText = `width:${size}px;height:${size}px;background:#24324a;border:2px solid #d9a441;`;
      bar.appendChild(c);
    }
  }

  nextAnim() { this.animIdx = (this.animIdx + 1) % ANIM_LIST.length; this.playAll(ANIM_LIST[this.animIdx]); }
  playAll(a: string) { for (const x of this.actors) x.obj.play(a, { loop: true }); }

  stage(p: Record<string, string>) {
    const s = this.scene;
    this.sky = createSky(s, { shadows: true, fog: true, time: p.time ? +p.time : 10.5, environment: true });
    // a ship's deck: the game's PBR planks (Poly Haven wood_floor_deck, as used by the ship)
    const L = new THREE.TextureLoader();
    const tx = (f: string, srgb: boolean) => { const t = L.load('models/ship/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const arm = tx('wood_floor_deck_arm.jpg', false);
    const mat = new THREE.MeshStandardMaterial({ map: tx('wood_floor_deck_diff.jpg', true), normalMap: tx('wood_floor_deck_nor.jpg', false), aoMap: arm, roughnessMap: arm, roughness: 1, metalness: 0 });
    const g = new THREE.CircleGeometry(40, 64); g.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(g, mat); ground.receiveShadow = true; s.add(ground);
  }

  exit() {
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove); removeEventListener('wheel', this.onWheel); removeEventListener('keydown', this.onKey);
    for (const a of this.actors) a.obj.dispose();
    this.king?.dispose(); this.king = null;
    this.actors = []; this.root?.remove();
    this.sky?.dispose();
  }

  king: VoidKing | null = null;
  update(dt: number) {
    this.king?.update(this.freeze >= 0 ? 0 : dt);
    const vel = this.walk ? _vel.set(0, 0, this.walk) : null;
    if (this.freeze >= 0) { if (this.t < this.freeze) { const step = 1 / 30; while (this.t < this.freeze) { this.t += step; for (const a of this.actors) a.obj.update(step, vel ? { velocity: vel } : {}); } } }
    else { this.t += dt; for (const a of this.actors) a.obj.update(dt, vel ? { velocity: vel } : {}); }
    // pad: RS orbit, triggers zoom, A next anim
    const look = input.axis2('look');
    this.yaw -= look.x * dt * 2; this.pitch = Math.max(-0.1, Math.min(1.4, this.pitch + look.y * dt * 1.5));
    if (input.pressed('confirm')) this.nextAnim();
    if (this.spin) this.yaw += dt * 0.3;
    const c = this.camera;
    const cp = Math.cos(this.pitch);
    c.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, Math.max(0.3, this.target.y + Math.sin(this.pitch) * this.dist), this.target.z + Math.cos(this.yaw) * cp * this.dist);
    c.lookAt(this.target);
    c.updateMatrixWorld();
    this.sky.update(dt, c);
    const w = innerWidth, h = innerHeight;
    for (const a of this.actors) {
      const o = a.obj as Character;
      _p.copy(o.root.position); _p.y -= 0.12;
      _p.project(c);
      a.label.style.left = ((_p.x * 0.5 + 0.5) * w).toFixed(0) + 'px'; a.label.style.top = ((-_p.y * 0.5 + 0.5) * h).toFixed(0) + 'px';
    }
  }
}
const _p = new THREE.Vector3(), _vel = new THREE.Vector3();

export default () => new CharLab();
