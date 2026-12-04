// REWIND: death. The world freezes and drains to ink; out of the ink the Ledger King sits writing on his stone, and
// your save pages come down on cords before him as WANTED posters (portrait, label, where, gold, bounty, torn /
// stitched state). Choose one: he tears it, time runs back to it, and what the torn strip cost is read out. A torn
// page can be stitched once (Ledger Ink). Or suspend the run and walk away: the death keeps, here, until you Continue.
// KBM: arrows / mouse / Enter, E stitch, Esc suspend. Pad: d-pad / A, X stitch, B suspend.
// params: { frame?: canvas (the frozen last frame, from menu/flow fallToRewind), cause?, where?, resumed?, demo? }
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { save } from '../core/save';
import { G, meta } from '../core/state';
import { clamp, damp, fmt } from '../core/util';
import { ENV } from '../gfx/sky';
import { POSTU } from '../gfx/postfx';
import { buildLedgerSet, type LedgerSet } from '../chars/herokit/ledger';
import { ui, h, FocusNav, glyph, confirm, dialogue, inkFlood } from '../ui';
import { LEDGER_LINES } from '../data/story';
import type { SavePoster, RunState } from '../data/types';
import { PaperProp } from './menu/paper';
import { wantedArt, fontsReady, type WantedInfo } from './menu/pages';
import { resumeRun } from './menu/flow';
import { MistSheets } from './menu/atmos';
import './menu/sounds';
import './menu/menu.css';

export const MODE_ID = 'rewind';

const CAM = new THREE.Vector3(0, 2.3, 4.6);
const LOOK = new THREE.Vector3(0, 3.45, -6);
const PIN_Y = 3.02, SPACING = 0.94, PW = 0.62, PH = 0.83;
const STAMP: Record<string, string | undefined> = { clean: undefined, torn: 'TORN', stitched: 'MENDED', scarred: 'LAST TEAR' };

interface Hung { p: SavePoster; prop: PaperProp; btn: HTMLButtonElement; home: THREE.Vector3; drop: number; dropV: number; rect: { x: number; y: number; w: number; h: number; z: number } }

const sec = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));
const stateOf = (p: SavePoster): NonNullable<WantedInfo['state']> => (p.tear === 2 ? 'scarred' : p.tear === 1 ? 'torn' : p.repaired ? 'stitched' : 'clean');
const STATE_TEXT: Record<string, string> = {
  clean: 'A clean page.',
  torn: 'Torn once. The torn strip costs a third of the gold and half the cargo.',
  stitched: 'Stitched. It will hold one more tear.',
  scarred: 'Scarred. This is the last tear it can take.',
};

class RewindMode implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 220);
  private built: Promise<void> | null = null;
  private ready = false; private busy = true;
  private set: LedgerSet | null = null;
  private hung: Hung[] = []; private focused: Hung | null = null;
  private root: HTMLElement | null = null; private nav: FocusNav | null = null; private card: HTMLElement | null = null;
  private spot!: THREE.SpotLight; private mist!: MistSheets; private envTex: THREE.Texture | null = null;
  private t = 0; private camX = 0; private demo = false; private token = 0;
  private saved = { fog: new THREE.Color(), key: new THREE.Color(), light: 0, mist: 0, shafts: 0 };
  private par = new THREE.Vector2(); private _v = new THREE.Vector3();

  async enter(params?: Record<string, unknown>) {
    this.ready = false; this.busy = true; this.token++;
    const token = this.token;
    this.demo = !!params?.demo;
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    if (!this.built) this.built = this.build();
    await this.built;
    this.applyLook();
    this.clearPosters();
    this.buildDom();
    this.set?.play('write', { fade: 0 });
    this.camera.position.copy(CAM); this.camera.lookAt(LOOK); this.camX = 0;
    audio.music('rewind');
    this.ready = true;
    void this.sequence(params ?? {}, token); // the scene runs while the ledger plays out (modes.go returns now)
  }

  // ------------------------------------------------------------------------------------------------ build (once)
  private async build() {
    const S = this.scene;
    S.background = new THREE.Color(0x030407);
    S.fog = new THREE.FogExp2(0x05070c, 0.028);
    const pm = new THREE.PMREMGenerator(engine.renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    S.environment = this.envTex; S.environmentIntensity = 0.08;
    // a cold rim from behind the stone, a warm key on the pages, the King's own candles
    const rim = new THREE.DirectionalLight(0x7d93c8, 0.9); rim.position.set(-4, 14, -26); S.add(rim);
    const fill = new THREE.HemisphereLight(0x1c2436, 0x050403, 0.35); S.add(fill);
    this.spot = new THREE.SpotLight(0xffc488, 42, 16, 0.62, 0.85, 1.6);
    this.spot.position.set(0.4, 7.6, 2.2); this.spot.target.position.set(0, 2.7, -0.9);
    this.spot.castShadow = true; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.bias = -0.0005; this.spot.shadow.normalBias = 0.02;
    S.add(this.spot, this.spot.target);
    // a pale shaft from nowhere on the King himself
    const crown = new THREE.SpotLight(0xa9b9e6, 150, 34, 0.3, 0.75, 1.4);
    crown.position.set(1.5, 16, -5); crown.target.position.set(0, 4.6, -13);
    S.add(crown, crown.target);
    const set = await buildLedgerSet({ detail: true }).catch((e) => { console.warn('[rewind] ledger set', e); return null; });
    if (set) {
      set.root.position.set(0, -14.0, -10.5); // the King's seat just above the line of pages, ~17 m off
      S.add(set.root); this.set = set;
      set.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    }
    // ink mist drifting in the dark between us and the stone
    const cards: number[][] = [];
    for (let i = 0; i < 9; i++) cards.push([((i * 7.3) % 12) - 6, -2.2 + (i % 3) * 0.8, -3 - i * 1.6, 12 + (i % 4) * 3, 4 + (i % 3), (i % 5 - 2) * 0.1, 0.22 + (i % 3) * 0.06]);
    this.mist = new MistSheets(cards, 31); S.add(this.mist.group);
  }

  private applyLook() {
    const s = this.saved;
    s.fog.copy(ENV.uFogCol.value); s.key.copy(ENV.uKeyCol.value); s.light = ENV.uLightning.value; s.mist = POSTU.uMist.value; s.shafts = POSTU.uShafts.value;
    ENV.uFogCol.value.setRGB(0.05, 0.06, 0.09); ENV.uKeyCol.value.setRGB(0.5, 0.42, 0.34); ENV.uLightning.value = 0;
    POSTU.uMist.value = 0; POSTU.uShafts.value = 0;
    engine.grading({ exposure: 1.25, sat: 0.82, contrast: 1.14, tint: [1.0, 0.98, 1.03], vignette: 0.62, bloom: 0.55, lift: [0, 0.002, 0.01] });
  }
  private restoreLook() {
    const s = this.saved;
    ENV.uFogCol.value.copy(s.fog); ENV.uKeyCol.value.copy(s.key); ENV.uLightning.value = s.light; POSTU.uMist.value = s.mist; POSTU.uShafts.value = s.shafts;
  }

  // ------------------------------------------------------------------------------------------------ the sequence
  private async sequence(params: Record<string, unknown>, token: number) {
    const alive = () => token === this.token && modes.currentId === MODE_ID;
    const frame = params.frame as HTMLCanvasElement | undefined;
    if (frame) await this.drain(frame);
    if (!alive()) return;
    const posters = this.demo ? demoPosters() : save.list();
    audio.sfx('king_whisper', { vol: 0.55 });
    await this.hang(posters);
    if (!alive()) return;
    this.root?.classList.add('shown');
    this.set?.play('gaze_down', { fade: 0.8 });
    if (!posters.length) {
      await dialogue.play(LEDGER_LINES.noPages);
      if (!alive()) return;
      save.clearRun(); if (G?.flags) G.flags.pendingRewind = false;
      await modes.go('menu', { from: 'rewind' }, { transition: 'ink' });
      return;
    }
    if (!params.resumed) await dialogue.play(meta.rewinds === 0 ? LEDGER_LINES.firstDeath : LEDGER_LINES.death);
    if (!alive()) return;
    this.set?.play('write', { fade: 1 });
    this.busy = false;
    this.buildNav();
  }

  /** the frozen world loses its colour and the ink takes it */
  private async drain(frame: HTMLCanvasElement) {
    const root = this.root!;
    const el = h('canvas', 'rw-frame', root) as HTMLCanvasElement;
    el.width = frame.width; el.height = frame.height; el.getContext('2d')!.drawImage(frame, 0, 0);
    audio.sfx('ink_dark', { vol: 0.8 });
    await sec(0.12);
    el.classList.add('drain');
    const flood = inkFlood({ parent: root, seed: 41 });
    await sec(0.45);
    await flood.cover(1.9);
    el.remove();
    audio.sfx('ledger_book', { vol: 0.6 });
    await sec(0.25);
    await flood.reveal(1.3);
    flood.destroy();
  }

  /** each page comes down out of the dark on its cord */
  private async hang(list: SavePoster[]) {
    await fontsReady;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const look = p.snapshot?.captain?.look ?? null;
      const art = await wantedArt({
        name: p.captainName, bounty: p.bounty, look, seed: 7 + i * 13, state: stateOf(p),
        title: 'WANTED', line: `${p.label}  ·  Day ${p.day}`, stamp: STAMP[stateOf(p)],
      });
      const prop = new PaperProp({ w: PW, h: PH, art, cord: 9, seed: 3 + i * 2.1, tearAt: 0.16 });
      const x = (i - (n - 1) / 2) * SPACING;
      const home = new THREE.Vector3(x, PIN_Y + Math.cos(i * 1.7) * 0.05, -0.8 - Math.abs(x) * 0.16);
      prop.group.position.copy(home).y += 4.2;
      prop.group.rotation.y = -x * 0.07;
      prop.windK = 0.35;
      this.scene.add(prop.group);
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'menu-hit ui-block'; btn.setAttribute('aria-label', p.label);
      const hg: Hung = { p, prop, btn, home, drop: 4.2 + i * 0.9, dropV: 0, rect: { x: 0, y: 0, w: 0, h: 0, z: 0 } };
      this.hung.push(hg);
      this.root?.appendChild(btn);
      btn.onclick = () => this.choose(hg);
      btn.onfocus = () => this.focus(hg);
      btn.onmouseenter = () => { if (!this.busy) btn.focus(); };
      setTimeout(() => audio.sfx('paper_rustle', { vol: 0.4, rate: 0.9 + i * 0.03 }), 200 + i * 160);
    }
    await sec(0.9 + n * 0.16);
  }

  private clearPosters() {
    for (const hg of this.hung) { hg.prop.dispose(); hg.btn.remove(); }
    this.hung = []; this.focused = null;
  }

  // ------------------------------------------------------------------------------------------------ dom
  private buildDom() {
    this.root?.remove(); this.nav?.destroy(); this.nav = null;
    const root = (this.root = h('div', 'menu-root rw-root', ui.layer('mode')));
    const head = h('div', 'rw-head', root);
    h('div', 'rw-title', head, 'The Ledger');
    h('div', 'rw-sub', head, 'Choose a page. Everything after the tear is his.');
    this.card = h('div', 'rw-card s-parch', root);
    const prompts = h('div', 'rw-prompts', root);
    prompts.append(glyph('confirm', { text: 'Tear back to this page' }), glyph('interact', { text: 'Stitch' }), glyph('cancel', { text: 'Suspend & quit' }));
  }

  private buildNav() {
    if (!this.root) return;
    this.nav?.destroy();
    this.nav = new FocusNav(this.root, {
      autofocus: this.hung[0]?.btn ?? false,
      onBack: () => { void this.suspendQuit(); },
      onX: () => { if (this.focused) void this.stitch(this.focused); },
      onKey: (e) => { if ((e.code === 'KeyE' || e.code === 'KeyR') && this.focused) { void this.stitch(this.focused); return true; } return false; },
    });
    this.hung[0]?.btn.focus();
  }

  private focus(hg: Hung | null) {
    if (this.focused === hg) return;
    this.focused?.prop.hover(false);
    this.focused = hg;
    if (!hg || !this.card) return;
    hg.prop.hover(true);
    const p = hg.p, st = stateOf(p);
    const c = this.card; c.replaceChildren();
    h('div', 'rw-label', c, p.label);
    h('div', 'rw-where', c, `Day ${p.day}  ·  ${p.locationName}  ·  ${p.shipName}`);
    const row = h('div', 'rw-row', c);
    h('span', '', row, `${fmt(p.gold)} G`); h('span', '', row, `Bounty ${fmt(p.bounty)} G`); h('span', '', row, `Crew ${p.crewNames.length}`);
    h('div', 'rw-state rw-' + st, c, STATE_TEXT[st] + (save.canRepair(p) ? '  It can be stitched once.' : ''));
    c.classList.add('on');
  }

  // ------------------------------------------------------------------------------------------------ actions
  private async choose(hg: Hung) {
    if (this.busy || !this.ready) return;
    this.busy = true;
    const p = hg.p, st = stateOf(p);
    ui.sfx('click', 0.7); hg.prop.press();
    const ok = await confirm({
      title: `Tear back to "${p.label}"?`, text: `Day ${p.day}, ${p.locationName}. ${STATE_TEXT[st]}`,
      yes: 'Tear it', no: 'Not this page', danger: st !== 'clean',
    });
    if (!ok) { this.busy = false; hg.btn.focus(); return; }
    if (st === 'torn' || st === 'scarred') await dialogue.play([LEDGER_LINES.tornWarning]);
    this.card?.classList.remove('on'); this.root?.classList.add('tearing');
    this.nav?.destroy(); this.nav = null;
    // he tears it
    this.set?.play('tear_page', { fade: 0.25 });
    await sec(0.55);
    engine.shake(0.25);
    await hg.prop.tear({ dir: new THREE.Vector3(0.4, -1, 0.6) });
    for (const o of this.hung) if (o !== hg) o.dropV -= 1.5 + Math.random();
    audio.sfx('king_whisper', { vol: 0.5, rate: 0.9 });
    // time runs back
    let lost = { lostGold: 0, lostCargo: 0, tearBefore: p.tear as number };
    let gone = false;
    if (!this.demo) {
      try { lost = save.rewindTo(p.id); } catch (e) { console.warn('[rewind] rewindTo', e); }
      if (lost.tearBefore === 2) { save.remove(p.id); gone = true; }
    } else if (p.tear > 0) lost = { lostGold: Math.round(p.gold * 0.3), lostCargo: 3, tearBefore: p.tear };
    await this.showLosses(p, lost, gone);
    if (!this.demo) {
      if (G?.flags) G.flags.pendingRewind = false;
      save.suspend();
      await resumeRun('ink');
    } else await modes.go('menu', { from: 'rewind' }, { transition: 'ink' });
  }

  private async showLosses(p: SavePoster, lost: { lostGold: number; lostCargo: number; tearBefore: number }, gone: boolean) {
    if (!this.root) return;
    const el = h('div', 'rw-losses', this.root);
    h('div', 'rw-l-head', el, 'Torn back to');
    h('div', 'rw-l-label', el, p.label);
    h('div', 'rw-l-where', el, `Day ${p.day}  ·  ${p.locationName}`);
    if (lost.tearBefore > 0) h('div', 'rw-l-cost', el, `The torn strip stays with him:  -${fmt(lost.lostGold)} G  ·  -${lost.lostCargo} cargo`);
    else h('div', 'rw-l-cost clean', el, 'A clean tear. Nothing more is owed. Yet.');
    if (gone) h('div', 'rw-l-cost', el, 'The page did not survive the tear.');
    audio.sfx('ledger_book', { vol: 0.7 });
    requestAnimationFrame(() => el.classList.add('on'));
    await sec(3.1);
  }

  private async stitch(hg: Hung) {
    if (this.busy || !this.ready) return;
    const p = hg.p;
    if (!save.canRepair(p) && !(this.demo && p.tear === 1 && !p.repaired)) { ui.sfx('error'); this.flashState(p.tear === 0 ? 'Nothing to stitch: the page is whole.' : 'It has been stitched before. It will not take thread again.'); return; }
    const inv = G?.inventory ?? [];
    const ink = inv.find((s) => s.id === 'ledger_ink' && s.qty > 0);
    if (!ink && !this.demo) { ui.sfx('error'); this.flashState('Stitching needs Ledger Ink, and you carry none.'); return; }
    this.busy = true;
    const ok = await confirm({ title: `Stitch "${p.label}"?`, text: 'One Ledger Ink. A stitched page holds one more tear.', yes: 'Stitch it', no: 'Leave it' });
    if (!ok) { this.busy = false; hg.btn.focus(); return; }
    if (ink) { ink.qty--; if (G) G.inventory = inv.filter((s) => s.qty > 0); }
    if (!this.demo) save.repair(p.id); else { p.tear = 0; p.repaired = true; }
    const fresh = this.demo ? p : save.list().find((x) => x.id === p.id) ?? p;
    hg.p = fresh;
    audio.sfx('quill_scratch', { vol: 0.8 }); hg.prop.kick(1.2);
    const art = await wantedArt({ name: fresh.captainName, bounty: fresh.bounty, look: fresh.snapshot?.captain?.look ?? null, seed: 7 + this.hung.indexOf(hg) * 13, state: stateOf(fresh), title: 'WANTED', line: `${fresh.label}  ·  Day ${fresh.day}`, stamp: STAMP[stateOf(fresh)] });
    hg.prop.setArt(art);
    await dialogue.play([LEDGER_LINES.repaired]);
    this.busy = false;
    this.focused = null; hg.btn.focus(); this.focus(hg);
  }

  private flashState(text: string) {
    const s = this.card?.querySelector('.rw-state'); if (!s) return;
    s.textContent = text; s.classList.remove('warn'); void (s as HTMLElement).offsetWidth; s.classList.add('warn');
  }

  private async suspendQuit() {
    if (this.busy) return;
    this.busy = true;
    const ok = await confirm({ title: 'Leave the Ledger?', text: 'Your death keeps. You will stand here again when you Continue.', yes: 'Suspend & quit', no: 'Stay' });
    if (!ok) { this.busy = false; this.focused?.btn.focus(); return; }
    if (!this.demo) { if (G?.flags) G.flags.pendingRewind = true; save.suspend(); }
    await modes.go('menu', { from: 'rewind' }, { transition: 'ink' });
  }

  // ------------------------------------------------------------------------------------------------ frame
  update(dt: number, realDt: number) {
    if (!this.ready) return;
    this.t += realDt;
    const t = this.t;
    // camera: a slow breath, a little parallax, panning along a long line of pages
    const m = input.mouse, look = input.axis2('look');
    this.par.x = damp(this.par.x, clamp(m.ndcX + look.x, -1, 1), 1.6, realDt); this.par.y = damp(this.par.y, clamp(m.ndcY - look.y, -1, 1), 1.6, realDt);
    const span = Math.max(0, (this.hung.length - 5) * SPACING * 0.5);
    const goalX = this.focused ? clamp(this.focused.home.x * 0.75, -span, span) : 0;
    this.camX = damp(this.camX, goalX, 2.2, realDt);
    const cp = this.camera.position;
    cp.set(CAM.x + this.camX + this.par.x * 0.22 + Math.sin(t * 0.21) * 0.05, CAM.y + this.par.y * 0.1 + Math.sin(t * 0.33) * 0.03, CAM.z);
    this.camera.lookAt(this._v.set(LOOK.x + this.camX * 0.6 + this.par.x * 0.4, LOOK.y + this.par.y * 0.25, LOOK.z));
    if (this.camera.aspect !== innerWidth / innerHeight) { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }
    this.set?.update(dt);
    this.mist.update(t, this.camera, 1);
    // pages drop on their cords and settle with a bounce
    const z = ui.zoom || 1;
    for (const hg of this.hung) {
      const g = hg.prop.group;
      if (hg.prop.state === 'idle') {
        hg.dropV += (-hg.drop * 38 - hg.dropV * 7.5) * realDt; hg.drop += hg.dropV * realDt;
        g.position.set(hg.home.x, hg.home.y + Math.max(-0.12, hg.drop), hg.home.z);
      }
      hg.prop.update(realDt);
      const r = hg.prop.screenRect(this.camera, hg.rect), s = hg.btn.style, pad = 4;
      s.left = `${((r.x - pad) / z).toFixed(0)}px`; s.top = `${((r.y - pad) / z).toFixed(0)}px`; s.width = `${((r.w + pad * 2) / z).toFixed(0)}px`; s.height = `${((r.h + pad * 2) / z).toFixed(0)}px`;
    }
    // the key light leans toward the chosen page
    if (this.focused) { this.spot.target.position.x = damp(this.spot.target.position.x, this.focused.home.x, 3, realDt); this.spot.position.x = this.spot.target.position.x * 0.5 + 0.4; }
    this.spot.intensity = 42 * (1 + Math.sin(t * 7.3) * 0.02 + Math.sin(t * 13.1) * 0.015);
    audio.listener(this.camera.position, this.camera);
    audio.ambience('rain', 0); audio.ambience('forest', 0);
  }

  exit() {
    this.ready = false; this.token++;
    this.nav?.destroy(); this.nav = null;
    this.clearPosters();
    this.root?.remove(); this.root = null; this.card = null;
    this.restoreLook();
  }
}

/** dev (#dev=rewind&demo=1): pages that never touch the real ledger */
function demoPosters(): SavePoster[] {
  const snap = (G ? JSON.parse(JSON.stringify(G)) : null) as RunState;
  const base = { captainName: G?.captain?.name ?? 'Captain', crewNames: (G?.crew ?? []).map((c) => c.name), shipName: G?.ship?.name ?? 'The Soggy Biscuit', power: G?.power ?? 10, snapshot: snap };
  const now = Date.now();
  const list: SavePoster[] = [
    { ...base, id: 'demo1', created: now - 4e6, label: 'Lighthouse Shrine', locationName: 'Mercy Rock', bounty: 0, day: 1, gold: 40, tear: 0, repaired: false },
    { ...base, id: 'demo2', created: now - 3e6, label: 'Harbour Shrine', locationName: 'Port Brindle', bounty: 1200, day: 4, gold: 310, tear: 1, repaired: false },
    { ...base, id: 'demo3', created: now - 2e6, label: 'Clawhold Gate', locationName: 'Clawhold', bounty: 4800, day: 7, gold: 905, tear: 0, repaired: true },
    { ...base, id: 'demo4', created: now - 1e6, label: 'Feather Shrine', locationName: 'Mossjaw Ruins', bounty: 9600, day: 9, gold: 1420, tear: 2, repaired: true },
  ];
  return list.reverse();
}

export default () => new RewindMode();
