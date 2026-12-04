// Bestiary dev mode: every creature (OddWorld creature engine, src/chars/life) on an uneven meadow, orbit camera,
// clip browser, a walking test over bumps (foot IK) and a chronophotograph filmstrip.
//   #dev=bestiary[&c=<creatureId>][&clip=<clip>][&cam=close|combat|lineup|walk|strip][&n=<strip frames>][&t=<hour>]
//                [&yaw=&pitch=&dist=][&at=<s>][&nocache]
//   (`at` freezes the selected creature's clip at that time: pose checks / screenshots)
// KBM: Q/E creature · W/S clip · Enter/Space replay · C camera · LMB-drag orbit · wheel zoom
// Pad: LB/RB creature · D-pad up/down clip · A replay · Y camera · RS orbit · LT/RT zoom
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { createSky, type Sky } from '../../gfx/sky';
import { fx } from '../../gfx/fx';
import { celGrass, grassSpots, GRASS_PAL } from '../../gfx/style';
import { ANIMALS } from '../../data/animals';
import { buildCreature, CREATURE_IDS, preloadCreatures, type Creature } from '../../chars/creatures';
import { CREATURE_CFG } from '../../chars/bestiary/defs';

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const CAMS = ['close', 'combat', 'lineup', 'walk', 'strip'] as const;
type Cam = (typeof CAMS)[number];
/** the lineup: big animals in the back row, small ones in front, Dumpling front and centre */
const LINEUP: Record<string, [number, number]> = {
  barnacow: [-3.9, -1.7], gulliath: [-1.3, -1.7], lanternray: [1.3, -1.9], bellowhog: [3.9, -1.7],
  crabbit: [-3.6, 0.9], woolwyrm: [-1.2, 0.9], puffgrouse: [1.2, 0.9], snapjaw: [3.6, 0.9],
};
/** the walking test runs back and forth along x (|x| < TRACK) on the line z = TRACK_Z, in front of the lineup */
const TRACK = 7, TRACK_Z = 3.4;
/** showcase chains: name -> [first clip, switch after s, second clip, restart after s] */
const CHAINS: Record<string, [string, number, string, number]> = {
  big_belch: ['belch_charge', 1.6, 'belch', 2.6],
  puff_and_pop: ['inflate', 3.2, 'deflate', 2.2],
};

/** rolling meadow with knee-high bumps along the walking track; rises into a bowl far out */
function groundY(x: number, z: number) {
  const r = Math.hypot(x, z), az = Math.abs(z), hill = 0.05 + 0.35 * Math.min(1, Math.max(0, (az - 4) / 10));
  return hill * Math.sin(x * 0.55 + 0.4) * Math.cos(z * 0.45) + 0.075 * Math.sin(x * 1.7 + z * 0.9) + 0.04 * Math.sin(x * 3.1 - z * 2.3)
    + Math.max(0, r - 24) ** 2 * 0.012
    // hummocks along the walking track (foot IK test): rounded humps about a stride apart
    + 0.12 * Math.max(0, Math.sin(x * 1.9 + 0.6)) ** 2 * Math.exp(-((z - TRACK_Z) ** 2) / 2.5);
}

interface Slot { id: string; c: Creature; home: THREE.Vector3; clip: number; t: number; loopT: number; dir: number; frozen?: boolean }

class BestiaryMode implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 400);
  private sky: Sky;
  private dom: HTMLElement;
  private slots: Slot[] = [];
  private cur = 0;
  private cam: Cam = 'close';
  private yaw = 0.7; private pitch = 0.28; private dist = 4.2; private target = new THREE.Vector3();
  private camOver: { yaw?: number; pitch?: number; dist?: number } = {};
  private freezeAt = -1;
  private disposables: { dispose(): void }[] = [];
  private vel = new THREE.Vector3();
  private ground = groundY;
  private stripX = 0;
  private onResize = () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); };

  async enter(params: Record<string, string> = {}) {
    this.sky = createSky(this.scene);
    this.sky.setTime(Number(params.t ?? 10.5));
    engine.view(this.scene, this.camera);
    addEventListener('resize', this.onResize);
    this.buildGround();
    this.dom = document.createElement('div');
    this.dom.style.cssText = 'position:fixed;left:24px;top:20px;z-index:20;pointer-events:none;color:#f3e7cc;text-shadow:0 2px 3px #000a;max-width:420px';
    document.body.appendChild(this.dom);
    this.dom.innerHTML = '<div style="font-family:var(--font-title);font-size:32px">Sculpting the bestiary...</div>';

    if (params.cam && (CAMS as readonly string[]).includes(params.cam)) this.cam = params.cam as Cam;
    const ids = CREATURE_IDS.filter((i) => CREATURE_CFG[i]);
    const sel = Math.max(0, ids.indexOf(params.c as never));
    if (this.cam === 'strip') {
      // chronophotograph: n copies of one creature, each walked for one more beat along the bumps, then held
      const id = ids[sel], n = Math.max(2, Math.min(10, Number(params.n ?? 7)));
      await preloadCreatures([id]);
      // one full stride spread over the n frames (the animator's gait clock), the copies a body length apart
      const spd = CREATURE_CFG[id].loco.walk, rg = buildCreature(id), r0 = rg.rigData.stride;
      rg.dispose();
      const stride = Math.max(0.05, r0 * (0.55 + 0.45 * Math.min(1.4, spd / (r0 * 3 + 0.1)))), cycle = (2 * stride) / spd;
      const beat = cycle / n, gap = CREATURE_CFG[id].radius * 2.7, warm = 1.5;
      for (let i = 0; i < n; i++) {
        const c = buildCreature(id);
        c.root.position.set(-TRACK * 0.8 + i * (gap - beat * spd), 0, TRACK_Z); c.root.rotation.y = Math.PI / 2;
        this.scene.add(c.root);
        const s: Slot = { id, c, home: c.root.position.clone(), clip: 0, t: 0, loopT: 0, dir: 1, frozen: true };
        this.slots.push(s);
        c.play('walk', { loop: true });
        this.walkFor(s, warm + i * beat, spd);
      }
    } else {
      await preloadCreatures(ids);
      ids.forEach((id, i) => {
        const c = buildCreature(id);
        const [hx, hz] = LINEUP[id] ?? [(i - (ids.length - 1) / 2) * 2.4, 0];
        const home = new THREE.Vector3(hx, 0, hz);
        home.y = this.ground(home.x, home.z);
        c.root.position.copy(home);
        c.root.rotation.y = 0.35;
        this.scene.add(c.root);
        const slot: Slot = { id, c, home, clip: 0, t: 0, loopT: 0, dir: 1 };
        c.onEvent = (e) => this.onEvent(slot, e);
        this.slots.push(slot);
      });
      this.cur = sel;
      if (params.clip) { const s = this.slots[this.cur]; const k = this.clipList(s).indexOf(params.clip); if (k >= 0) s.clip = k; }
      if (params.at != null) this.freezeAt = Number(params.at);
      for (const s of this.slots) this.start(s);
      if (this.cam === 'walk') this.toTrack(this.slots[this.cur]);
    }
    for (const k of ['yaw', 'pitch', 'dist'] as const) if (params[k] != null) this.camOver[k] = Number(params[k]);
    this.snapCam();
    this.target.copy(this.focus());
    this.hud();
    (window as unknown as { __bestiaryReady?: number }).__bestiaryReady = performance.now();  // screenshot tooling
  }

  exit() {
    removeEventListener('resize', this.onResize);
    for (const s of this.slots) s.c.dispose();
    for (const d of this.disposables) d.dispose();
    this.dom?.remove();
    this.sky?.dispose?.();
    delete (window as unknown as { __bestiaryReady?: number }).__bestiaryReady;
  }

  private buildGround() {
    const S = 120, N = 200, geo = new THREE.PlaneGeometry(S, S, N, N).rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, this.ground(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    const tex = new THREE.TextureLoader().load(`${BASE}models/tex/leafy_grass_diff.jpg`);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (S / 2.5), uv.getY(i) * (S / 2.5));
    const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xc8d890, roughness: 1 });
    const g = new THREE.Mesh(geo, mat); g.receiveShadow = true; g.userData.noInk = true;
    this.scene.add(g);
    // tufts: thick round the lineup's feet edges and the meadow, kept off the walking strip so the feet stay readable
    const spots = grassSpots(7000, -30, -26, 30, 22, (x, z) => (z > -3.2 && z < TRACK_Z + 1.3 && Math.abs(x) < 16 ? null : this.ground(x, z)), { h: [0.12, 0.32], seed: 11, dry: 0.15 });
    const grass = celGrass(spots, { pal: GRASS_PAL.tropic, ground: '#6f8a3a', lodAt: { x: 0, z: 0 }, lodNear: 16 });
    this.scene.add(grass);
    this.disposables.push(geo, mat, tex);
  }

  /** walk a slot along the track for `secs` in fixed steps (strip frames) */
  private walkFor(s: Slot, secs: number, spd: number) {
    const st = 1 / 30;
    for (let t = 0; t < secs; t += st) this.walkStep(s, st, spd);
  }
  private walkStep(s: Slot, dt: number, spd: number) {
    const r = s.c.root;
    r.position.x += s.dir * spd * dt;
    if (Math.abs(r.position.x) > TRACK) { s.dir = -Math.sign(r.position.x); }
    // turn round smoothly at the ends
    const want = s.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    let d = want - r.rotation.y; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    r.rotation.y += d * Math.min(1, dt * 3);
    r.position.y = this.ground(r.position.x, r.position.z);
    this.vel.set(Math.sin(r.rotation.y) * spd, 0, Math.cos(r.rotation.y) * spd);
    s.c.update(dt, { velocity: this.vel, ground: this.ground });
  }
  private toTrack(s: Slot) {
    s.c.root.position.set(-TRACK * 0.6, 0, TRACK_Z); s.c.root.rotation.y = Math.PI / 2; s.dir = 1;
    s.clip = Math.max(0, this.clipList(s).indexOf('walk')); this.start(s);
  }

  private clipList(s: Slot): string[] {
    const order = ['idle', 'walk', 'run', 'attack', 'hit', 'ko', 'happy'];
    const all = s.c.clips;
    const rest = all.filter((c) => !order.includes(c));
    const list = [...order.filter((c) => all.includes(c)), ...rest];
    for (const [k, [a, , b]] of Object.entries(CHAINS)) if (all.includes(a) && all.includes(b)) list.push(k);
    return list;
  }

  private start(s: Slot) {
    const name = this.clipList(s)[s.clip] ?? 'idle';
    s.t = 0;
    s.c.stop();
    const ch = CHAINS[name];
    if (ch) { s.c.play(ch[0]); s.loopT = ch[1]; return; }
    s.c.play(name, { loop: name === 'idle' || name === 'walk' || name === 'run' ? true : undefined });
    s.loopT = name === 'ko' ? 3.2 : 0;
  }

  private onEvent(s: Slot, e: string) {
    if (e.startsWith('puff:')) {
      const p = s.c.bonePos(e.slice(5));
      fx.play('smoke', p, { scale: 0.09, ramp: 'soot', duration: 0.5, quiet: true });
    } else if (e === 'release') {
      const from = s.c.mouthPos();
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(s.c.root.quaternion);
      const to = s.c.root.position.clone().addScaledVector(fwd, 9);
      if (s.id === 'woolwyrm') fx.fireballSplit(from, to, (p) => fx.play('explosion', p, { scale: 0.25, quiet: true }));
      else fx.play('impact', from, { scale: 0.4, quiet: true });
    } else if (e === 'hit') {
      fx.play('impact', s.c.mouthPos(), { scale: 0.4, quiet: true });
    }
  }

  private focus(): THREE.Vector3 {
    const s = this.slots[this.cur];
    if (this.cam === 'lineup') return new THREE.Vector3(0, 0.75, -0.4);
    if (this.cam === 'strip') { const h = this.slots[0]?.c.height ?? 1; return new THREE.Vector3(this.stripX, h * 0.55, TRACK_Z); }
    if (this.cam === 'walk') return new THREE.Vector3(s.c.root.position.x * 0.6, s.c.height * 0.5, TRACK_Z);
    // close: between the body's middle and the head, so faces stay in frame (also when knocked over)
    const mid = s.c.root.position.clone().setY(s.c.root.position.y + s.c.height * 0.5);
    return s.c.bones.head ? mid.lerp(s.c.bonePos('head', new THREE.Vector3()), 0.55) : mid;
  }

  private snapCam() {
    const s = this.slots[this.cur];
    if (!s) return;
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
    if (this.cam === 'combat') { this.yaw = 0.78; this.pitch = 0.92; this.dist = 12; }
    else if (this.cam === 'lineup') {
      // fit the whole row (plus ~2 m margin) into the horizontal FOV at any aspect ratio
      const halfW = 3.9 + 1.6;
      this.yaw = 0.0; this.pitch = 0.2; this.dist = Math.max(6, halfW / tanH + 1.5);
    } else if (this.cam === 'strip') {
      let x0 = Infinity, x1 = -Infinity;
      for (const sl of this.slots) { x0 = Math.min(x0, sl.c.root.position.x); x1 = Math.max(x1, sl.c.root.position.x); }
      const halfW = (x1 - x0) / 2 + s.c.height * 1.2;
      this.yaw = 0.0; this.pitch = 0.1; this.dist = Math.max(4, halfW / tanH);
      this.stripX = (x0 + x1) / 2;
    } else if (this.cam === 'walk') { this.yaw = 0.12; this.pitch = 0.12; this.dist = Math.max(6, TRACK * 0.9 / tanH + 2); }
    else { this.yaw = 0.7; this.pitch = 0.26; this.dist = Math.max(3.2, s.c.height * 3.6); }
    Object.assign(this, this.camOver);
  }

  private hud() {
    const s = this.slots[this.cur];
    if (!s) return;
    const def = ANIMALS[s.id];
    const list = this.cam === 'strip' ? ['walk (filmstrip)'] : this.clipList(s);
    const g = (a: Parameters<typeof input.glyph>[0]) => input.glyph(a).label;
    this.dom.innerHTML = `
      <div style="font-family:var(--font-title);font-size:40px;line-height:1">${def?.name ?? s.id}</div>
      <div style="font-family:var(--font-title);font-size:20px;opacity:.85;margin:2px 0 10px">${def?.species ?? ''} · ${s.c.tris} tris</div>
      <div style="font-family:var(--font-mono);font-size:16px;line-height:22px">${list.map((c, i) =>
        `<div style="opacity:${i === s.clip ? 1 : 0.55};color:${i === s.clip ? '#ffd27a' : 'inherit'}">${i === s.clip ? '&gt; ' : '&nbsp;&nbsp;'}${c}</div>`).join('')}</div>
      <div style="font-family:var(--font-pixel);font-size:16px;opacity:.7;margin-top:12px">${g('tabL')}/${g('tabR')} creature · ${g('up')}/${g('down')} clip · ${g('confirm')} replay · ${g('companion')} camera (${this.cam})</div>`;
  }

  update(dt: number, realDt: number) {
    const n = this.slots.length;
    if (!n) return;
    const strip = this.cam === 'strip';
    let dirty = false;
    if (!strip) {
      if (input.pressed('tabR') || input.pressed('cycleNext')) { this.cur = (this.cur + 1) % n; this.snapCam(); dirty = true; }
      if (input.pressed('tabL') || input.pressed('cyclePrev')) { this.cur = (this.cur + n - 1) % n; this.snapCam(); dirty = true; }
    }
    const s = this.slots[this.cur];
    const list = this.clipList(s);
    if (!strip) {
      if (input.pressed('down')) { s.clip = (s.clip + 1) % list.length; this.start(s); dirty = true; }
      if (input.pressed('up')) { s.clip = (s.clip + list.length - 1) % list.length; this.start(s); dirty = true; }
      if (input.pressed('confirm')) this.start(s);
      if (input.pressed('companion')) {
        const was = this.cam;
        this.cam = CAMS[(CAMS.indexOf(this.cam) + 1) % (CAMS.length - 1)];
        if (this.cam === 'walk') this.toTrack(s);
        else if (was === 'walk') { s.c.root.position.copy(s.home); s.c.root.rotation.y = 0.35; s.clip = 0; this.start(s); }
        this.snapCam(); dirty = true;
      }
    }
    if (dirty) this.hud();
    for (const sl of this.slots) {
      if (sl.frozen) continue;
      if (this.freezeAt >= 0 && sl === s) {  // pose check: run straight to `at` (fixed steps, frame-rate independent), then hold
        while (this.freezeAt - sl.t > 1e-4) { const st = Math.min(1 / 30, this.freezeAt - sl.t); sl.t += st; sl.c.update(st, { ground: this.ground }); }
        continue;
      }
      if (this.cam === 'walk' && sl === s) {
        const name = this.clipList(sl)[sl.clip];
        const L = CREATURE_CFG[sl.id as keyof typeof CREATURE_CFG].loco, spd = name === 'run' ? L.run : name === 'walk' ? L.walk : 0;
        if (spd > 0) { this.walkStep(sl, dt, spd); continue; }
      }
      sl.t += dt;
      const name = this.clipList(sl)[sl.clip];
      const ch = CHAINS[name];
      if (ch && sl.loopT > 0 && sl.t > sl.loopT) { sl.c.play(ch[2]); sl.loopT = -1; sl.t = 0; }
      else if (ch && sl.loopT < 0 && sl.t > ch[3]) this.start(sl);
      else if (name === 'ko' && sl.t > sl.loopT && sl.loopT > 0) { sl.c.play('getup'); sl.loopT = -1; sl.t = 0; }
      else if (name === 'ko' && sl.loopT < 0 && sl.t > 1.6) this.start(sl);
      else if (!ch && name !== 'ko' && !sl.c.isPlaying(name) && !['idle', 'walk', 'run'].includes(name) && sl.t > 0.6) { if (sl.t > 1.6) this.start(sl); }
      sl.c.update(dt, { velocity: null, ground: this.ground, lookAt: this.cam === 'close' && sl === s ? this.camera.position : null });
    }
    // orbit camera
    const look = input.axis2('look');
    if (input.mouse.down[0] && !input.mouse.overUI) { this.yaw -= input.mouse.dx * 0.006; this.pitch += input.mouse.dy * 0.004; }
    this.yaw -= look.x * realDt * 2.2; this.pitch += look.y * realDt * 1.6;
    if (input.mouse.wheel) this.dist *= Math.exp(input.mouse.wheel * 0.001);
    if (input.down('zoomIn') || input.down('cardFocus')) this.dist *= Math.exp(-realDt * 1.2);
    if (input.down('zoomOut') || input.down('wheel')) this.dist *= Math.exp(realDt * 1.2);
    this.pitch = Math.max(-0.05, Math.min(1.35, this.pitch));
    this.dist = Math.max(1.2, Math.min(60, this.dist));
    this.target.lerp(this.focus(), 1 - Math.exp(-realDt * 6));
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
    this.camera.lookAt(this.target);
    this.sky.setFocus(this.target, this.cam === 'lineup' || strip ? 16 : 8);
    this.sky.update(dt, this.camera);
    fx.update(dt, this.camera);
  }
}

export const MODE_ID = 'bestiary';
export default () => new BestiaryMode();
