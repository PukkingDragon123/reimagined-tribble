// Bestiary dev mode: every lowpix creature on a sand/grass patch under the real sun + sky, orbit camera, clip browser.
//   #dev=bestiary[&c=<creatureId>][&clip=<clip>][&cam=combat|close|lineup][&t=<hour>][&yaw=&pitch=&dist=][&at=<s>]
//   (`at` freezes the selected creature's clip at that time: pose checks / screenshots)
// KBM: Q/E creature · W/S clip · Enter/Space replay · C camera (close / combat 12 m / lineup) · LMB-drag orbit · wheel zoom
// Pad: LB/RB creature · D-pad up/down clip · A replay · Y camera · RS orbit · LT/RT zoom
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { createSky, type Sky } from '../../gfx/sky';
import { fx } from '../../gfx/fx';
import { ANIMALS } from '../../data/animals';
import { buildCreature, CREATURE_IDS, preloadCreatures, type Creature } from '../../chars/creatures';
import { CREATURE_CFG } from '../../chars/bestiary/defs';

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const CAMS = ['close', 'combat', 'lineup'] as const;
const SPACING = 3.2;
/** showcase chains: name -> [first clip, switch after s, second clip, restart after s] */
const CHAINS: Record<string, [string, number, string, number]> = {
  big_belch: ['belch_charge', 1.6, 'belch', 2.6],
  puff_and_pop: ['inflate', 3.2, 'deflate', 2.2],
};

function groundMat(name: string, rep: number) {
  const L = new THREE.TextureLoader();
  const t = (k: string, srgb: boolean) => {
    const x = L.load(`${BASE}models/tex/${name}_${k}.jpg`);
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rep, rep); x.anisotropy = 8;
    x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return x;
  };
  const arm = t('arm', false);
  return new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor', false), aoMap: arm, roughnessMap: arm, metalnessMap: arm, metalness: 1 });
}

function radialAlpha(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const rg = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  rg.addColorStop(0, '#fff'); rg.addColorStop(0.62, '#fff'); rg.addColorStop(1, '#000');
  g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
  // break the rim up so the grass edge reads as a real patch, not a circle
  for (let i = 0; i < 900; i++) {
    const a = Math.random() * Math.PI * 2, r = 70 + Math.random() * 58;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.3)';
    g.beginPath(); g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 2 + Math.random() * 7, 0, Math.PI * 2); g.fill();
  }
  return new THREE.CanvasTexture(c);
}

interface Slot { id: string; c: Creature; home: THREE.Vector3; clip: number; t: number; loopT: number }

class BestiaryMode implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 400);
  private sky: Sky;
  private dom: HTMLElement;
  private slots: Slot[] = [];
  private cur = 0;
  private cam: (typeof CAMS)[number] = 'close';
  private yaw = 0.7; private pitch = 0.28; private dist = 4.2; private target = new THREE.Vector3();
  private camOver: { yaw?: number; pitch?: number; dist?: number } = {};
  private freezeAt = -1;
  private disposables: { dispose(): void }[] = [];
  private onResize = () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); };

  async enter(params: Record<string, string> = {}) {
    this.sky = createSky(this.scene);
    this.sky.setTime(Number(params.t ?? 10.5));
    engine.view(this.scene, this.camera);
    addEventListener('resize', this.onResize);
    // ground: beach sand + a grass patch
    const sand = groundMat('coast_sand_01', 10), grass = groundMat('sparse_grass', 7);
    grass.alphaMap = radialAlpha(); grass.transparent = false; grass.alphaTest = 0.5;
    grass.polygonOffset = true; grass.polygonOffsetFactor = -1;
    const g0 = new THREE.Mesh(new THREE.CircleGeometry(40, 96), sand);
    const g1 = new THREE.Mesh(new THREE.CircleGeometry(17, 96), grass);
    for (const g of [g0, g1]) { g.rotation.x = -Math.PI / 2; g.receiveShadow = true; this.scene.add(g); this.disposables.push(g.geometry, g.material as THREE.Material); }
    g1.position.y = 0.004;
    this.dom = document.createElement('div');
    this.dom.style.cssText = 'position:fixed;left:24px;top:20px;z-index:20;pointer-events:none;color:#f3e7cc;text-shadow:0 2px 3px #000a;max-width:420px';
    document.body.appendChild(this.dom);
    this.dom.innerHTML = '<div style="font-family:var(--font-title);font-size:32px">Loading bestiary...</div>';

    const ids = CREATURE_IDS.filter((i) => CREATURE_CFG[i]);
    await preloadCreatures(ids);
    ids.forEach((id, i) => {
      const c = buildCreature(id);
      const home = new THREE.Vector3((i - (ids.length - 1) / 2) * SPACING, 0, 0);
      c.root.position.copy(home);
      c.root.rotation.y = 0.35;
      this.scene.add(c.root);
      const slot: Slot = { id, c, home, clip: 0, t: 0, loopT: 0 };
      c.onEvent = (e) => this.onEvent(slot, e);
      this.slots.push(slot);
    });
    this.cur = Math.max(0, ids.indexOf(params.c as never));
    if (params.cam && (CAMS as readonly string[]).includes(params.cam)) this.cam = params.cam as never;
    if (params.clip) { const s = this.slots[this.cur]; const k = this.clipList(s).indexOf(params.clip); if (k >= 0) s.clip = k; }
    for (const k of ['yaw', 'pitch', 'dist'] as const) if (params[k] != null) this.camOver[k] = Number(params[k]);
    if (params.at != null) this.freezeAt = Number(params.at);
    for (const s of this.slots) this.start(s);
    this.snapCam();
    this.hud();
  }

  exit() {
    removeEventListener('resize', this.onResize);
    for (const s of this.slots) s.c.dispose();
    for (const d of this.disposables) d.dispose();
    this.dom?.remove();
    this.sky?.dispose?.();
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
      fx.fireballSplit(from, to, (p) => fx.play('explosion', p, { scale: 0.25, quiet: true }));
    } else if (e === 'hit') {
      const p = s.c.mouthPos();
      fx.play('impact', p, { scale: 0.4, quiet: true });
    }
  }

  private snapCam() {
    const s = this.slots[this.cur];
    if (!s) return;
    if (this.cam === 'combat') { this.yaw = 0.78; this.pitch = 0.92; this.dist = 12; }
    else if (this.cam === 'lineup') {
      // fit the whole row (plus ~2 m margin) into the horizontal FOV at any aspect ratio
      const halfW = ((this.slots.length - 1) / 2) * SPACING + 2;
      const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
      this.yaw = 0.0; this.pitch = 0.2; this.dist = Math.max(12, halfW / tanH);
    }
    else { this.yaw = 0.7; this.pitch = 0.26; this.dist = Math.max(3.2, s.c.height * 3.6); }
    Object.assign(this, this.camOver);
  }

  private hud() {
    const s = this.slots[this.cur];
    if (!s) return;
    const def = ANIMALS[s.id];
    const list = this.clipList(s);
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
    let dirty = false;
    if (input.pressed('tabR') || input.pressed('cycleNext')) { this.cur = (this.cur + 1) % n; this.snapCam(); dirty = true; }
    if (input.pressed('tabL') || input.pressed('cyclePrev')) { this.cur = (this.cur + n - 1) % n; this.snapCam(); dirty = true; }
    const s = this.slots[this.cur];
    const list = this.clipList(s);
    if (input.pressed('down')) { s.clip = (s.clip + 1) % list.length; this.start(s); dirty = true; }
    if (input.pressed('up')) { s.clip = (s.clip + list.length - 1) % list.length; this.start(s); dirty = true; }
    if (input.pressed('confirm')) this.start(s);
    if (input.pressed('companion')) { this.cam = CAMS[(CAMS.indexOf(this.cam) + 1) % CAMS.length]; this.snapCam(); dirty = true; }
    if (dirty) this.hud();
    // showcase loops: replay one-shots, chain the big belch, get up after a KO
    for (const sl of this.slots) {
      if (this.freezeAt >= 0 && sl === s) {  // pose check: run straight to `at` (fixed steps, frame-rate independent), then hold
        while (this.freezeAt - sl.t > 1e-4) { const st = Math.min(1 / 30, this.freezeAt - sl.t); sl.t += st; sl.c.update(st, {}); }
        continue;
      }
      sl.t += dt;
      const name = this.clipList(sl)[sl.clip];
      const ch = CHAINS[name];
      if (ch && sl.loopT > 0 && sl.t > sl.loopT) { sl.c.play(ch[2]); sl.loopT = -1; sl.t = 0; }
      else if (ch && sl.loopT < 0 && sl.t > ch[3]) this.start(sl);
      else if (name === 'ko' && sl.t > sl.loopT && sl.loopT > 0) { sl.c.play('getup'); sl.loopT = -1; sl.t = 0; }
      else if (name === 'ko' && sl.loopT < 0 && sl.t > 1.6) this.start(sl);
      else if (!ch && name !== 'ko' && !sl.c.isPlaying(name) && !['idle', 'walk', 'run'].includes(name) && sl.t > 0.6
        && !sl.c.clips.includes(name + '_loop')) { if (sl.t > 1.6) this.start(sl); }
      sl.c.update(dt, { lookAt: this.cam === 'close' && sl === s ? this.camera.position : null });
    }
    // orbit camera
    const look = input.axis2('look');
    if (input.mouse.down[0] && !input.mouse.overUI) { this.yaw -= input.mouse.dx * 0.006; this.pitch += input.mouse.dy * 0.004; }
    this.yaw -= look.x * realDt * 2.2; this.pitch += look.y * realDt * 1.6;
    if (input.mouse.wheel) this.dist *= Math.exp(input.mouse.wheel * 0.001);
    if (input.down('zoomIn') || input.down('cardFocus')) this.dist *= Math.exp(-realDt * 1.2);
    if (input.down('zoomOut') || input.down('wheel')) this.dist *= Math.exp(realDt * 1.2);
    this.pitch = Math.max(-0.05, Math.min(1.35, this.pitch));
    this.dist = Math.max(1.2, Math.min(40, this.dist));
    const focus = this.cam === 'lineup' ? new THREE.Vector3(0, 0.6, 0) : s.c.root.position.clone().setY(s.c.height * 0.5);
    this.target.lerp(focus, 1 - Math.exp(-realDt * 6));
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
    this.camera.lookAt(this.target);
    this.sky.setFocus(this.target, this.cam === 'lineup' ? 16 : 8);
    this.sky.update(dt, this.camera);
    fx.update(dt, this.camera);
  }
}

export const MODE_ID = 'bestiary';
export default () => new BestiaryMode();
