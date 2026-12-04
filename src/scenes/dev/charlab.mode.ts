// Dev stage for characters (CHARS): line-ups on a sunny deck-like stage under an isometric-ish camera.
//   #dev=charlab&show=crew|races|npcs|creatures|anims|portraits|one
//   extra: &anim=<id> (play on everyone) &char=<crewId|preset> (show=one) &t=<sec> (freeze time) &cam=yaw,pitch,dist
//          &walk=<m/s> (treadmill)  &expr=<expression>  &spin=1  &atlas=1 (show the painted atlas of the first character)
// Mouse: LMB drag orbit, wheel zoom. Keys: 1-9 play anims on all, Space cycles anims.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { el } from '../../core/util';
import { CAPTAIN_LOOK, CREW_POOL } from '../../data/crew';
import type { CharLook } from '../../data/types';
import { Character } from '../../chars/character';
import { ANIM_LIST } from '../../chars/anims';
import { PRESETS, randomTownsfolk, raceLineup } from '../../chars/presets';
import { buildCreature, CREATURE_IDS, type Creature } from '../../chars/creatures';
import { portrait } from '../../chars/portrait';

export const MODE_ID = 'charlab';

interface Actor { obj: Character | Creature; label: HTMLElement; name: string }

class CharLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 400);
  root!: HTMLElement;
  actors: Actor[] = [];
  yaw = 0.62; pitch = 0.62; dist = 16; target = new THREE.Vector3(0, 1.1, 0);
  freeze = -1; spin = false; t = 0; walk = 0;
  animIdx = 0;
  private drag = false; private last = { x: 0, y: 0 };
  private onDown = (e: MouseEvent) => { this.drag = true; this.last = { x: e.clientX, y: e.clientY }; };
  private onUp = () => { this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag) return; this.yaw -= (e.clientX - this.last.x) * 0.006; this.pitch = Math.max(0.02, Math.min(1.4, this.pitch + (e.clientY - this.last.y) * 0.004)); this.last = { x: e.clientX, y: e.clientY }; };
  private onWheel = (e: WheelEvent) => { this.dist = Math.max(2, Math.min(80, this.dist * (1 + Math.sign(e.deltaY) * 0.08))); };
  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space') { this.animIdx = (this.animIdx + 1) % ANIM_LIST.length; this.playAll(ANIM_LIST[this.animIdx]); }
    const n = parseInt(e.key, 10); if (n >= 1 && n <= 9) this.playAll(['attack_slash', 'attack_heavy', 'flurry', 'shoot', 'throw', 'dodge', 'hit', 'knockdown', 'cheer'][n - 1]);
  };

  async enter(p: Record<string, string> = {}) {
    this.scene.clear(); this.actors = [];
    this.root = el('div', 'charlab', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:5;';
    this.stage();
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove); addEventListener('wheel', this.onWheel); addEventListener('keydown', this.onKey);
    const show = p.show || 'crew';
    this.freeze = p.t != null ? +p.t : -1; this.spin = p.spin === '1'; this.walk = p.walk ? +p.walk : 0;
    const list: { look?: CharLook; creature?: string; name: string; personality?: string }[] = [];
    if (show === 'crew') {
      list.push({ look: CAPTAIN_LOOK, name: 'Captain', personality: 'cocky' });
      for (const c of CREW_POOL) list.push({ look: c.look, name: c.name.split(' ')[0] });
    } else if (show === 'races') {
      for (const r of raceLineup(+(p.seed || 1))) list.push({ look: r.look, name: r.name });
    } else if (show === 'npcs') {
      for (const k of Object.keys(PRESETS)) list.push({ look: PRESETS[k].look, name: PRESETS[k].name, personality: PRESETS[k].personality });
    } else if (show === 'town') {
      for (let i = 0; i < 12; i++) { const l = randomTownsfolk(+(p.seed || 7) + i); list.push({ look: l, name: l.race }); }
    } else if (show === 'creatures') {
      for (const id of CREATURE_IDS) list.push({ creature: id, name: id });
    } else if (show === 'one') {
      const id = p.char || 'captain';
      const crew = CREW_POOL.find((c) => c.id === id);
      const look = id === 'captain' ? CAPTAIN_LOOK : crew ? crew.look : PRESETS[id]?.look;
      if (look) list.push({ look, name: id, personality: PRESETS[id]?.personality }); else list.push({ creature: id, name: id });
    } else if (show === 'anims') {
      const look = p.char ? (CREW_POOL.find((c) => c.id === p.char)?.look ?? PRESETS[p.char]?.look ?? CAPTAIN_LOOK) : CAPTAIN_LOOK;
      const anims = (p.list || 'idle,walk,run,attack_slash,attack_heavy,flurry,shoot,block,dodge,hit,knockdown,cheer,laugh,point,rally,carry').split(',');
      for (const a of anims) list.push({ look, name: a });
    }
    const n = list.length;
    const spacing = show === 'creatures' ? 3.2 : show === 'anims' ? 2.2 : 2.0;
    const cols = show === 'anims' || show === 'town' ? Math.ceil(Math.sqrt(n * 1.6)) : n;
    let x = 0;
    list.forEach((it, i) => {
      let obj: Character | Creature;
      if (it.creature) obj = buildCreature(it.creature);
      else obj = new Character(it.look!, { personality: it.personality, seed: i * 31 + 7 });
      const col = i % cols, row = Math.floor(i / cols);
      const w = Math.max(spacing, (obj as Character).radius ? (obj as Character).radius * 3.2 : spacing);
      if (show === 'anims' || show === 'town') obj.root.position.set((col - (cols - 1) / 2) * spacing * 1.2, 0, -row * spacing * 1.6);
      else { obj.root.position.set(x + w / 2, 0, 0); x += w; }
      this.scene.add(obj.root);
      const label = el('div', '', this.root, it.name);
      label.style.cssText = 'position:absolute;transform:translate(-50%,0);font-family:var(--font-title);font-size:18px;color:#f6e7c8;text-shadow:0 2px 0 #2a1a10,0 0 6px #000;white-space:nowrap;';
      this.actors.push({ obj, label, name: it.name });
      if (show === 'anims') obj.play(it.name, { loop: true });
    });
    if (show !== 'anims' && show !== 'town') for (const a of this.actors) a.obj.root.position.x -= x / 2;
    if (p.anim) this.playAll(p.anim);
    if (p.expr) for (const a of this.actors) (a.obj as Character).setExpression?.(p.expr);
    const span = show === 'anims' || show === 'town' ? cols * spacing * 1.2 : x;
    this.dist = Math.max(6, span * 0.85);
    if (show === 'one') { this.dist = Math.max(4.5, ((this.actors[0].obj as Character).height ?? 2) * 2.6); this.target.set(0, ((this.actors[0].obj as Character).height ?? 1.5) * 0.5, 0); }
    if (show === 'anims' || show === 'town') this.target.set(0, 1, -Math.floor((n - 1) / cols) * spacing * 0.8);
    if (p.cam) { const [y, pi, d] = p.cam.split(',').map(Number); this.yaw = y; this.pitch = pi; this.dist = d; }
    if (show === 'portraits' || p.portraits === '1') this.portraits(list);
    if (p.atlas === '1' && this.actors[0]) {
      const ch = this.actors[0].obj as Character;
      const c = (ch.template.pix as unknown as { toCanvas(s: number): HTMLCanvasElement }).toCanvas(1);
      c.style.cssText = 'position:absolute;right:8px;top:8px;width:' + (+(p.atlas_px || 256)) + 'px;image-rendering:pixelated;border:2px solid #000;';
      this.root.appendChild(c);
    }
    (window as unknown as Record<string, unknown>).__charlab = this;
  }

  portraits(list: { look?: CharLook; name: string }[]) {
    const bar = el('div', '', this.root);
    bar.style.cssText = 'position:absolute;left:8px;bottom:8px;display:flex;gap:6px;';
    for (const it of list) {
      if (!it.look) continue;
      const c = portrait(it.look, { pose: 'bust', expression: 'happy', size: 128 });
      c.style.cssText = 'width:128px;height:128px;image-rendering:pixelated;background:#24324a;border:2px solid #d9a441;';
      bar.appendChild(c);
    }
  }

  playAll(a: string) { for (const x of this.actors) x.obj.play(a, { loop: true }); }

  stage() {
    const s = this.scene;
    s.background = new THREE.Color(0x7fb6d9);
    s.fog = new THREE.Fog(0x7fb6d9, 60, 220);
    const hemi = new THREE.HemisphereLight(0xb8dcff, 0xc8a070, 0.9); s.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0d6, 1.7); sun.position.set(14, 22, 12); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    const sc = sun.shadow.camera as THREE.OrthographicCamera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 90; sc.updateProjectionMatrix();
    s.add(sun); s.add(sun.target);
    const rim = new THREE.DirectionalLight(0x9fd0ff, 0.7); rim.position.set(-10, 8, -14); s.add(rim);
    // planked deck disc
    const g = new THREE.CircleGeometry(60, 48); g.rotateX(-Math.PI / 2);
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; const x = cv.getContext('2d')!;
    for (let i = 0; i < 8; i++) { x.fillStyle = ['#b98a58', '#a97b4c', '#c39462', '#b08050'][i % 4]; x.fillRect(0, i * 8, 64, 8); x.fillStyle = '#6e4a2c'; x.fillRect(0, i * 8 + 7, 64, 1); x.fillRect((i * 23) % 64, i * 8, 1, 8); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(30, 30); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(g, new THREE.MeshToonMaterial({ map: t })); ground.receiveShadow = true; s.add(ground);
  }

  exit() {
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove); removeEventListener('wheel', this.onWheel); removeEventListener('keydown', this.onKey);
    for (const a of this.actors) a.obj.dispose();
    this.actors = []; this.root?.remove();
  }

  update(dt: number) {
    if (this.freeze >= 0) { if (this.t < this.freeze) { const step = 1 / 30; while (this.t < this.freeze) { this.t += step; for (const a of this.actors) a.obj.update(step, this.walk ? { velocity: _vel.set(0, 0, this.walk) } : {}); } } }
    else { this.t += dt; for (const a of this.actors) a.obj.update(dt, this.walk ? { velocity: _vel.set(0, 0, this.walk) } : {}); }
    if (this.spin) this.yaw += dt * 0.3;
    const c = this.camera;
    c.position.set(this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
    c.lookAt(this.target);
    c.updateMatrixWorld();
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
