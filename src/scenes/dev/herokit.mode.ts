// Dev stage for HEROKIT: the Ledgerstone with the Ledger King enthroned on top, in a misty forest clearing, and a
// line-up of the races wearing their race parts (HumanRig + garments + herokit GLBs).
//   #dev=herokit[&view=set|lineup|king|stone|races][&cam=yaw,pitch,dist[,tx,ty,tz]][&clip=<king clip>][&part=<part clip>]
//                [&spin=1][&t=<sec> freeze] [&time=<hour>] [&fog=0..1]
// Mouse: LMB drag orbit, RMB drag pan, wheel zoom. Keys: V / Tab next view, C next King clip, 1-4 race-part clips
// (wings folded/open/flap/glide, gills flare, cog vent), T turntable. Pad: RS orbit, LS pan, LT/RT zoom,
// Y next view, X next King clip, RB next part clip, A turntable.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { el, damp } from '../../core/util';
import { createSky, ENV, type Sky } from '../../gfx/sky';
import { POSTU } from '../../gfx/postfx';
import { scatter } from '../../gfx/props';
import { model } from '../../gfx/models';
import { HumanRig, type Appearance, type Outfit, type LookPart } from '../../chars/limbo/humanRig';
import type { Proportions } from '../../chars/limbo/reshape';
import type { AnimInput } from '../../chars/limbo/humanAnim';
import { attachRaceParts, type RaceKit } from '../../chars/herokit/raceparts';
import { buildLedgerSet, KING_CLIPS, type LedgerSet } from '../../chars/herokit/ledger';

export const MODE_ID = 'herokit';

interface Actor { name: string; rig: HumanRig; kit: RaceKit | null; label: HTMLElement; head: THREE.Vector3 }

// The line-up: one of each race, built straight on the Limbo HumanRig with Limbo's own garments (self-contained, so
// the stage keeps working while the crew look mapping evolves), wearing their herokit parts.
interface CastDef { name: string; parts: string[]; app: Partial<Appearance>; outfit: Outfit; prop?: Proportions; scale?: number }
const lp = (tex: string, color: number, extra: Partial<LookPart> = {}): LookPart => ({ tex, color, ...extra });
const CAST: CastDef[] = [
  { name: 'Human', parts: [], app: { skin: 0x9a6a47, hair: 0x1d1612, hairStyle: 'ponytail', build: 'slim', bodyShape: 0.8 },
    outfit: { torso: lp('c_shirt_button', 0xe2d8c0, { sleeve: 'long' }), torsoOuter: lp('c_coat', 0x3d5a4a, { sleeve: 'long' }), legs: lp('c_slacks', 0x4a3a2a), feet: lp('c_shoes_boot', 0x2a1c14) },
    prop: { legs: 1.08, arms: 1.05 } },
  { name: 'Gillfolk', parts: ['gill_crest', 'gill_cheeks', 'gill_forearm_fin'], app: { skin: 0x5f9ea6, hair: 0x223038, hairStyle: 'bald', build: 'slim', bodyShape: 0.2 },
    outfit: { torso: lp('c_shirt', 0xd9c49a, { sleeve: 'none' }), legs: lp('c_shorts', 0x2e4a5c), legsKind: 'shorts' },
    prop: { arms: 1.12, legs: 1.06, neck: 1.08 } },
  { name: 'Beastkin (boar)', parts: ['beast_boar'], app: { skin: 0x7a5a44, hair: 0x2a2320, hairStyle: 'bald', build: 'heavy', bodyShape: 0.1 },
    outfit: { torso: lp('c_sweater', 0x6b5a48, { sleeve: 'long' }), torsoOuter: lp('c_jacket_leather', 0x5b2b26, { sleeve: 'long' }), legs: lp('c_slacks', 0x3a3030), feet: lp('c_shoes_boot', 0x241810) },
    prop: { girth: 1.14, shoulders: 1.22, armG: 1.18, neck: 0.85 }, scale: 1.08 },
  { name: 'Beastkin (raccoon)', parts: ['beast_raccoon'], app: { skin: 0x6f6a6e, hair: 0x2b2b30, hairStyle: 'bald', build: 'average', bodyShape: 0.7 },
    outfit: { torso: lp('c_shirt_stripe', 0xb0353a, { sleeve: 'long' }), torsoOuter: lp('c_jacket', 0x3a3f55, { sleeve: 'long' }), legs: lp('c_slacks', 0x4a4236), feet: lp('c_shoes_boot', 0x2a1c14) },
    scale: 0.86 },
  { name: 'Beastkin (crow): Rook Marrowby', parts: ['beast_crow'], app: { skin: 0x2a2a33, hair: 0x101014, hairStyle: 'bald', build: 'slim', bodyShape: 0.25 },
    outfit: { torso: lp('c_shirt_button', 0xefe6d2, { sleeve: 'long' }), torsoOuter: lp('c_coat', 0x1e222c, { sleeve: 'long' }), legs: lp('c_slacks', 0x2a2420), feet: lp('c_shoes_boot', 0x1a1410), sash: lp('c_shirt', 0xc8962f) },
    prop: { legs: 1.06, neck: 1.1 } },
  { name: 'Giant', parts: [], app: { skin: 0xb9906b, hair: 0x3b3530, hairStyle: 'curly', build: 'heavy', bodyShape: 0.05, facialHair: 'beard' },
    outfit: { torso: lp('c_sweater', 0x6b4a2e, { sleeve: 'short' }), legs: lp('c_slacks', 0x3c5a3a), feet: lp('c_shoes_boot', 0x3a2618) },
    prop: { girth: 1.12, chest: 1.08, shoulders: 1.3, armG: 1.2, legG: 1.12, hands: 1.2, neck: 0.85 }, scale: 1.55 },
  { name: 'Skyborn', parts: ['sky_wings'], app: { skin: 0xefdcc7, hair: 0xe9e4f2, hairStyle: 'long', build: 'slim', bodyShape: 0.75 },
    outfit: { torso: lp('c_shirt_button', 0xe8e1d0, { sleeve: 'long' }), legs: lp('c_slacks', 0x3f4f7a), feet: lp('c_shoes_boot', 0x4a3424) },
    prop: { legs: 1.1, neck: 1.1, girth: 0.94 }, scale: 1.05 },
  { name: 'Cogborn', parts: ['cog_head', 'cog_boiler', 'cog_pauldron', 'cog_piston'], app: { skin: 0x8a6a3a, hair: 0x222222, hairStyle: 'bald', build: 'stocky', bodyShape: 0.2 },
    outfit: { torso: lp('c_sweater', 0x2e2a26, { sleeve: 'long' }), legs: lp('c_slacks', 0x2a2622), feet: lp('c_shoes_boot', 0x1e1a16), hands: lp('c_gloves', 0x3a3026) },
    prop: { girth: 1.08, armG: 1.1, legs: 0.92 }, scale: 0.92 },
];

const IDLE: AnimInput = {
  speed: 0, stance: 'stand', full: '', action: '', actionT: 0, actionDur: 0, twoHanded: false, limp: 0, tired: 0, panic: 0, cold: 0,
  aimPitch: 0, holdingLight: false, holding: false, lookYaw: 0, fidget: true,
};

const VIEWS: Record<string, [number, number, number, number, number, number]> = {
  // yaw, pitch, dist, target x, y, z
  set: [0.42, 0.16, 58, 0, 11, 6],
  lineup: [0.18, 0.1, 10.5, 0, 1.25, 17],
  king: [0.3, 0.05, 15, 0, 21.5, 1],
  stone: [-0.75, 0.12, 40, 0, 8, 0],
  races: [0.0, 0.06, 7.5, 0, 1.3, 17],
};
const PART_CLIPS = ['folded', 'open', 'flap', 'glide', 'flare', 'vent'];

class HerokitLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.2, 3000);
  root!: HTMLElement;
  label!: HTMLElement;
  sky!: Sky;
  set: LedgerSet | null = null;
  actors: Actor[] = [];
  yaw = 0.42; pitch = 0.16; dist = 58; target = new THREE.Vector3(0, 11, 6);
  yawT = 0.42; pitchT = 0.16; distT = 58; targetT = new THREE.Vector3(0, 11, 6);
  spin = false; freeze = -1; t = 0;
  viewIdx = 0; kingClip = 0; partClip = 0;
  private saved = { fogK: 0, mistDen: 0, mistH: 0, mist: 0, mistCol: new THREE.Color(), shafts: 0 };
  private drag: 0 | 1 | 2 = 0; private last = { x: 0, y: 0 };
  private onDown = (e: MouseEvent) => { this.drag = e.button === 2 ? 2 : 1; this.last = { x: e.clientX, y: e.clientY }; this.spin = false; };
  private onUp = () => { this.drag = 0; };
  private onMove = (e: MouseEvent) => {
    if (!this.drag) return; const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y; this.last = { x: e.clientX, y: e.clientY };
    if (this.drag === 1) { this.yawT -= dx * 0.006; this.pitchT = Math.max(-0.25, Math.min(1.45, this.pitchT + dy * 0.004)); }
    else this.pan(-dx * this.dist * 0.0015, dy * this.dist * 0.0015);
  };
  private onCtx = (e: Event) => e.preventDefault();

  async enter(p: Record<string, string> = {}) {
    this.scene.clear(); this.actors = [];
    this.root = el('div', 'herokit', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    this.label = el('div', '', this.root);
    this.label.style.cssText = 'position:absolute;left:16px;top:12px;font-family:var(--font-pixel, monospace);font-size:16px;color:#efe3c8;text-shadow:0 2px 0 #000,0 0 6px #000;white-space:pre;';
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    addEventListener('contextmenu', this.onCtx);
    this.stage(p);
    const [setR, lineR] = await Promise.allSettled([this.buildSet(p), this.buildLineup()]);
    if (setR.status === 'rejected') console.error('[herokit] set', setR.reason);
    if (lineR.status === 'rejected') console.error('[herokit] lineup', lineR.reason);
    const v = p.view && VIEWS[p.view] ? p.view : 'set';
    this.viewIdx = Object.keys(VIEWS).indexOf(v);
    this.applyView(v, true);
    if (p.cam) {
      const [y, pi, d, tx, ty, tz] = p.cam.split(',').map(Number);
      this.yaw = this.yawT = y; this.pitch = this.pitchT = pi; this.dist = this.distT = d;
      if (tx != null && !isNaN(tx)) { this.target.set(tx, ty, tz); this.targetT.copy(this.target); }
    }
    if (p.spin === '1') this.spin = true;
    if (p.t) this.freeze = +p.t;
    if (p.clip && this.set) { const i = KING_CLIPS.indexOf(p.clip); if (i >= 0) { this.kingClip = i; this.set.play(p.clip); } }
    if (p.part) { const i = PART_CLIPS.indexOf(p.part); if (i >= 0) { this.partClip = i; this.playPart(p.part); } }
    if (this.freeze >= 0) this.advance(this.freeze);
    this.hud();
    (window as unknown as { __herokit: HerokitLab }).__herokit = this;
  }

  /** misty forest clearing: fog-morning sky, low sun through the haze, leaf-litter floor, trees fading into mist */
  stage(p: Record<string, string>) {
    this.sky = createSky(this.scene, { shadows: true, fog: true, time: p.time ? +p.time : 9.2, environment: true });
    this.sky.setFocus(new THREE.Vector3(0, 8, 6), 34);
    const s = this.saved;
    s.fogK = ENV.fogK; s.mistDen = POSTU.uMistDen.value; s.mistH = POSTU.uMistH.value; s.mist = POSTU.uMist.value;
    s.mistCol.copy(POSTU.uMistCol.value); s.shafts = POSTU.uShafts.value;
    ENV.fogK = p.fog ? +p.fog : 0.45;
    POSTU.uMistDen.value = 0.03; POSTU.uMistH.value = 5.5; POSTU.uMist.value = 1.0; POSTU.uShafts.value = 0.9;
    POSTU.uMistCol.value.set(0.62, 0.68, 0.66);
    // forest floor: Poly Haven leaf litter, tiled, with a mossy apron round the stone
    const tl = new THREE.TextureLoader(), base = (import.meta.env?.BASE_URL ?? '/') + 'models/tex/';
    const t = (f: string, srgb: boolean) => { const x = tl.load(base + f); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(70, 70); x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
    const arm = t('forest_leaves_02_arm.jpg', false);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(260, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: t('forest_leaves_02_diff.jpg', true), normalMap: t('forest_leaves_02_nor.jpg', false), roughnessMap: arm, aoMap: arm, color: 0x9a9a88, roughness: 1 }));
    ground.receiveShadow = true; ground.name = 'forestFloor';
    this.scene.add(ground);
    // the clearing's rim: trees, ferns and moss-grown rocks (shared world props), thinning into the mist
    const rnd = mulberry(7);
    const trees: { x: number; y: number; z: number; ry: number; s: number }[] = [];
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2, r = 34 + rnd() * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const ang = Math.atan2(x, z);
      if (ang > -0.5 && ang < 1.2 && r < 90) continue; // keep the camera side of the clearing open
      trees.push({ x, y: 0, z, ry: rnd() * 6.28, s: 1.3 + rnd() * 0.9 });
    }
    try { this.scene.add(scatter('tree', trees, { shadows: true, variants: 5, leaf: '#9ab07a', color: '#8a8070' } as never)); } catch (e) { console.warn('[herokit] trees', e); }
    const ferns: { x: number; y: number; z: number; ry: number; s: number }[] = [];
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2, r = 14 + rnd() * 30;
      ferns.push({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r, ry: rnd() * 6.28, s: 0.9 + rnd() * 1.2 });
    }
    try { this.scene.add(scatter('fern', ferns, { shadows: false, variants: 4, color: '#6f8f4a' } as never)); } catch (e) { console.warn('[herokit] ferns', e); }
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, r = 16 + rnd() * 22;
      try {
        const m = model((['rock_a', 'rock_b', 'rock_c', 'stump', 'roots'] as const)[i % 5], { h: 1.2 + rnd() * 2.2 });
        m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); m.rotation.y = rnd() * 6.28;
        this.scene.add(m);
      } catch { /* model not loaded */ }
    }
  }

  async buildSet(p: Record<string, string>) {
    this.set = await buildLedgerSet({ detail: p.detail !== '0' });
    this.scene.add(this.set.root);
  }

  async buildLineup() {
    const gap = 1.8, x0 = -((CAST.length - 1) * gap) / 2;
    await Promise.all(CAST.map(async (c, i) => {
      const app = { skin: 0xd0a080, hair: 0x2a2018, hairStyle: 'short', face: i % 6, build: 'average', height: 1, ...c.app } as Appearance;
      let rig: HumanRig;
      try { rig = new HumanRig(app, { proportions: c.prop, hd: true }); rig.setOutfit(c.outfit); }
      catch (e) { console.error('[herokit] rig', c.name, e); return; }
      const sc = c.scale ?? 1;
      rig.root.scale.setScalar(sc);
      rig.root.position.set(x0 + i * gap + (sc > 1.3 ? 0.15 : 0), 0, 17 + (i % 2) * 0.4);
      rig.root.rotation.y = 0.1 - (i - CAST.length / 2) * 0.03;
      this.scene.add(rig.root);
      let kit: RaceKit | null = null;
      if (c.parts.length) {
        try { kit = await attachRaceParts(rig, c.parts, { prop: c.prop }); } catch (e) { console.warn('[herokit] parts', c.name, e); }
      }
      const label = el('div', '', this.root);
      label.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font-family:var(--font-pixel, monospace);font-size:16px;color:#efe3c8;text-shadow:0 2px 0 #000,0 0 6px #000;white-space:nowrap;';
      label.textContent = c.name;
      this.actors.push({ name: c.name, rig, kit, label, head: new THREE.Vector3() });
    }));
  }

  /** dev: re-hang an actor's race parts with a two-tone feather tint (e.g. __herokit.retint('Skyborn', 0x4a3a5a, 0xc23b2e)) */
  async retint(name: string, feather: number, tip: number) {
    const a = this.actors.find((x) => x.name === name);
    if (!a?.kit) return 'no actor';
    const ids = [...new Set(a.kit.parts.map((p) => p.def.id))];
    a.kit.dispose();
    a.kit = await attachRaceParts(a.rig, ids, { tint: { feather, tip } });
    return 'retinted';
  }

  pan(dx: number, dy: number) {
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.targetT.addScaledVector(r, dx); this.targetT.y = Math.max(0.3, this.targetT.y + dy);
  }

  applyView(v: string, snap = false) {
    const [y, pi, d, tx, ty, tz] = VIEWS[v];
    this.yawT = y; this.pitchT = pi; this.distT = d; this.targetT.set(tx, ty, tz);
    if (snap) { this.yaw = y; this.pitch = pi; this.dist = d; this.target.copy(this.targetT); }
  }

  playPart(clip: string) {
    for (const a of this.actors) a.kit?.play(clip, { loop: !['flare', 'vent'].includes(clip) });
  }

  hud() {
    const v = Object.keys(VIEWS)[this.viewIdx];
    const pad = input.device === 'pad';
    this.label.textContent = `HEROKIT  view ${v}  king ${KING_CLIPS[this.kingClip]}  parts ${PART_CLIPS[this.partClip]}\n`
      + (pad ? 'RS orbit  LS pan  LT/RT zoom  Y view  X king clip  RB part clip  A turntable'
        : 'LMB orbit  RMB pan  wheel zoom  V view  C king clip  1-6 part clips  T turntable');
  }

  advance(dt: number) {
    this.set?.update(dt);
    for (const a of this.actors) { a.rig.animate(dt, IDLE); a.kit?.update(dt); }
  }

  update(dt: number, realDt: number) {
    // ---- input
    const look = input.axis2('look'), mv = input.axis2('move');
    if (Math.abs(look.x) + Math.abs(look.y) > 0) { this.yawT -= look.x * realDt * 1.8; this.pitchT = Math.max(-0.25, Math.min(1.45, this.pitchT + look.y * realDt * 1.2)); this.spin = false; }
    if (input.device === 'pad' && Math.abs(mv.x) + Math.abs(mv.y) > 0) this.pan(mv.x * this.dist * realDt, -mv.y * this.dist * realDt * 0.5);
    const zoom = input.mouse.wheel + (input.trigger(7) - input.trigger(6)) * realDt * 8;
    if (zoom) this.distT = Math.max(1.5, Math.min(400, this.distT * Math.pow(1.12, zoom)));
    let dirty = false;
    if (input.key('KeyV') || input.key('Tab') || input.pressed('companion')) { this.viewIdx = (this.viewIdx + 1) % Object.keys(VIEWS).length; this.applyView(Object.keys(VIEWS)[this.viewIdx]); dirty = true; }
    if ((input.key('KeyC') || input.pressed('interact')) && this.set) { this.kingClip = (this.kingClip + 1) % KING_CLIPS.length; this.set.play(KING_CLIPS[this.kingClip]); dirty = true; }
    for (let i = 0; i < PART_CLIPS.length; i++) if (input.key('Digit' + (i + 1))) { this.partClip = i; this.playPart(PART_CLIPS[i]); dirty = true; }
    if (input.device === 'pad' && input.pressed('cycleNext')) { this.partClip = (this.partClip + 1) % PART_CLIPS.length; this.playPart(PART_CLIPS[this.partClip]); dirty = true; }
    if (input.key('KeyT') || (input.device === 'pad' && input.pressed('confirm'))) this.spin = !this.spin;
    if (dirty) this.hud();
    if (this.spin) this.yawT += realDt * 0.1;
    // ---- camera
    this.yaw = damp(this.yaw, this.yawT, 6, realDt); this.pitch = damp(this.pitch, this.pitchT, 6, realDt); this.dist = damp(this.dist, this.distT, 6, realDt);
    this.target.lerp(this.targetT, 1 - Math.exp(-6 * realDt));
    const cp = Math.cos(this.pitch);
    this.camera.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, Math.max(0.25, this.target.y + Math.sin(this.pitch) * this.dist), this.target.z + Math.cos(this.yaw) * cp * this.dist);
    this.camera.lookAt(this.target);
    // ---- world
    if (this.freeze < 0) this.advance(dt);
    this.sky.update(dt, this.camera);
    const v = new THREE.Vector3();
    for (const a of this.actors) {
      a.rig.bones.head.getWorldPosition(v); v.y += 0.42 * a.rig.root.scale.y; v.project(this.camera);
      a.label.style.display = v.z > 1 || this.dist > 30 ? 'none' : '';
      a.label.style.left = ((v.x + 1) / 2) * innerWidth + 'px'; a.label.style.top = ((1 - v.y) / 2) * innerHeight + 'px';
    }
  }

  exit() {
    ENV.fogK = this.saved.fogK; POSTU.uMistDen.value = this.saved.mistDen; POSTU.uMistH.value = this.saved.mistH;
    POSTU.uMist.value = this.saved.mist; POSTU.uMistCol.value.copy(this.saved.mistCol); POSTU.uShafts.value = this.saved.shafts;
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove);
    removeEventListener('contextmenu', this.onCtx);
    for (const a of this.actors) { a.kit?.dispose(); a.rig.dispose(); }
    this.actors = [];
    this.set?.dispose(); this.set = null;
    this.sky?.dispose();
    this.root?.remove();
  }
}

function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export default () => new HerokitLab();
