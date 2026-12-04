// MAIN MENU: an ancient mossy forest at dusk, rain hissing through the canopy. The root-bound Ledgerstone rises in
// its clearing with the Ledger King writing on top; lightning behind the stone throws him black against the sky.
// The menu is physical: ledger pages and a WANTED poster nailed to a giant trunk under a hanging lantern. They lift
// on hover, turn (Continue / Codex / Settings) or tear (New Voyage / Quit) when chosen. New Voyage: sign the ledger
// with a quill. KBM: mouse / arrows / Enter / Esc. Pad: d-pad / A / B.
import * as THREE from 'three';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { save } from '../core/save';
import { meta } from '../core/state';
import { clamp, damp } from '../core/util';
import { createSky, ENV, type Sky } from '../gfx/sky';
import { createWeather, type Weather } from '../gfx/weather';
import { POSTU } from '../gfx/postfx';
import { fx } from '../gfx/fx';
import { model } from '../gfx/models';
import { buildLedgerSet, type LedgerSet } from '../chars/herokit/ledger';
import { ui, h, FocusNav, glyph, confirm } from '../ui';
import { PaperProp } from './menu/paper';
import { stripArt, wantedArt } from './menu/pages';
import { buildForest, WET, type Forest, type TrunkSpec } from './menu/forest';
import { Fireflies, MistSheets, Shafts, Lightning, LitterFx } from './menu/atmos';
import { LedgerSigning } from './menu/sign';
import { peekSuspended, resumeRun, startVoyage } from './menu/flow';
import { openSettings } from './menu/settings';
import { Birds } from './menu/birds';
import './menu/sounds';
import './menu/menu.css';

export const MODE_ID = 'menu';

// ---- the set (world metres). The Ledgerstone stands at the origin; the King faces +x, toward the camera.
const CAM0 = new THREE.Vector3(30.5, 1.75, 8.2);
const LOOK0 = new THREE.Vector3(-1, 10.4, -1.8);
const FWD = LOOK0.clone().sub(CAM0).setY(0).normalize();
const RIGHT = new THREE.Vector3(-FWD.z, 0, FWD.x);
const UP = new THREE.Vector3(0, 1, 0);
const at = (f: number, r: number, y = 0) => CAM0.clone().addScaledVector(FWD, f).addScaledVector(RIGHT, r).setY(y);
const HERO = at(5.6, -2.75);
const SIGN_AT = new THREE.Vector3(12.6, 0, 3.4);

type PageId = 'continue' | 'new' | 'codex' | 'settings' | 'quit';
interface Page { id: PageId; prop: PaperProp; btn: HTMLButtonElement; label: string; desc: string; rect: { x: number; y: number; w: number; h: number; z: number } }
const ITEMS: { id: PageId; label: string; desc: string }[] = [
  { id: 'new', label: 'New Voyage', desc: 'Sign a new captain into the Ledger' },
  { id: 'codex', label: 'Codex', desc: 'What the ink remembers of the Wide Brine' },
  { id: 'settings', label: 'Settings', desc: 'Sound, sight and the feel of the helm' },
  { id: 'quit', label: 'Quit', desc: 'Leave the Ledger King to his pages' },
];

class MenuMode implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.1, 1800);
  private built: Promise<void> | null = null;
  private ready = false;
  private sky!: Sky; private weather!: Weather; private set: LedgerSet | null = null; private forest: Forest | null = null;
  private flies!: Fireflies; private mist!: MistSheets; private shafts!: Shafts; private bolt!: Lightning; private litter!: LitterFx;
  private birds: Birds | null = null;
  private signing!: LedgerSigning;
  private lantern = new THREE.Group(); private lanternSpot!: THREE.SpotLight; private lanternGlow!: THREE.PointLight; private lanternFlame!: THREE.Mesh;
  private pages: Page[] = [];
  private root: HTMLElement | null = null; private nav: FocusNav | null = null; private caption: HTMLElement | null = null;
  private focused: Page | null = null;
  private busy = false; private t = 0; private intro = 0;
  private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3();
  private camGoalPos = CAM0.clone(); private camGoalLook = LOOK0.clone(); private camOverride = false;
  private par = new THREE.Vector2();
  private gazeK = 0; private gazeAt = new THREE.Vector3(); private gazeGoal = new THREE.Vector3(); private lastMove = -99; private kingClip = 'write';
  private saved = { fogK: 0, mistDen: 0, mistH: 0, mist: 0, mistCol: new THREE.Color(), shafts: 0, wet: 0 };
  private stoneMats: { m: THREE.MeshStandardMaterial; r: number; c: THREE.Color }[] = [];
  private swing = { a: 0, v: 0 };
  private hadSuspended = false;
  private _v = new THREE.Vector3(); private _q = new THREE.Quaternion(); private _q2 = new THREE.Quaternion(); private _r = new THREE.Raycaster();
  private _eye = new THREE.Vector3(); private _dir = new THREE.Vector3(); private _fw = new THREE.Vector3(); private _q3 = new THREE.Quaternion(); private readonly _qI = new THREE.Quaternion();

  async enter(params?: Record<string, unknown>) {
    this.ready = false;
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    if (!this.built) this.built = this.build();
    await this.built;
    this.applyLook();
    await this.makePages();
    this.buildDom();
    this.busy = false; this.camOverride = false;
    this.intro = params?.from ? 0.85 : 0; // a quick settle when returning from the codex
    this.camPos.copy(CAM0).addScaledVector(FWD, -7).add(new THREE.Vector3(0, 2.6, 0));
    this.camLook.copy(LOOK0).add(new THREE.Vector3(0, 5, 0));
    if (this.intro) { this.camPos.copy(CAM0); this.camLook.copy(LOOK0); }
    this.camGoalPos.copy(CAM0); this.camGoalLook.copy(LOOK0);
    this.set?.play('write', { fade: 0 }); this.kingClip = 'write';
    audio.music('menu');
    this.bolt.nextIn = params?.from ? 6 : 1.6;
    this.ready = true;
    requestAnimationFrame(() => this.root?.classList.add('shown'));
  }

  // ------------------------------------------------------------------------------------------------ build (once)
  private async build() {
    const S = this.scene;
    this.sky = createSky(S, { shadows: true, fog: true, time: 19.0, environment: true });
    this.sky.setFocus(new THREE.Vector3(14, 4, 4), 26);
    this.weather = createWeather(S, { sky: this.sky, kind: 'rain' });
    (this.weather as unknown as { nextBolt: number }).nextBolt = Infinity; // our own lightning strikes behind the stone
    const setP = buildLedgerSet({ detail: true }).then((set) => {
      set.root.rotation.y = Math.PI / 2; // the King faces +x (the camera)
      S.add(set.root); this.set = set;
      set.root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if ((o as THREE.Mesh).isMesh && m?.isMeshStandardMaterial && !this.stoneMats.some((x) => x.m === m) && !(m.alphaTest > 0)) this.stoneMats.push({ m, r: m.roughness, c: m.color.clone() });
        if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
    }).catch((e) => console.warn('[menu] ledger set', e));
    // the forest: one giant trunk in the foreground carries the pages; more stand round the clearing in the rain
    const trunks: TrunkSpec[] = [
      { x: HERO.x, z: HERO.z, r: 1.3, h: 48, seed: 3.7, lobes: 6, roots: 5, radial: 56, rings: 60, lean: 0.015, leanDir: 2.4, branches: 2 },
      { ...xz(at(11, 7.6)), r: 1.75, h: 52, seed: 8.1, lobes: 5, roots: 4, radial: 40, rings: 44 },
      { ...xz(at(24, -14)), r: 2.1, h: 55, seed: 1.3, roots: 4 },
      { ...xz(at(44, 19)), r: 2.6, h: 60, seed: 5.5, roots: 3, radial: 32, rings: 30 },
      { ...xz(at(47, -20)), r: 2.3, h: 60, seed: 9.9, roots: 3, radial: 32, rings: 30 },
      { ...xz(at(58, 4)), r: 3.0, h: 64, seed: 2.2, roots: 3, radial: 32, rings: 30 },
      { ...xz(at(36, -30)), r: 1.9, h: 55, seed: 4.4, roots: 2, radial: 28, rings: 26 },
      { ...xz(at(30, 26)), r: 1.6, h: 52, seed: 6.6, roots: 2, radial: 28, rings: 26 },
      { ...xz(at(70, -9)), r: 3.4, h: 70, seed: 7.7, roots: 2, radial: 28, rings: 26 },
      { ...xz(at(18, 15)), r: 1.2, h: 44, seed: 3.3, roots: 3, radial: 32, rings: 32 },
      { ...xz(at(2.5, 9)), r: 1.5, h: 50, seed: 1.9, roots: 3, radial: 36, rings: 36 },
    ];
    const puddles: [number, number, number][] = [[10.5, 6.5, 1.6], [14.5, -1.5, 1.1], [19.5, 7.8, 1.3], [8.6, -5.5, 0.9], [23, 2.5, 0.8]];
    const forestP = buildForest({ seed: 11, trunks, clear: [[0, 0, 11.5], [SIGN_AT.x, SIGN_AT.z, 1.8], [CAM0.x, CAM0.z, 2.2]], view: { x: CAM0.x, z: CAM0.z, yaw: Math.atan2(FWD.x, FWD.z) }, puddles })
      .then((f) => { this.forest = f; S.add(f.group); });
    // atmosphere
    this.flies = new Fireflies(110, new THREE.Vector3(16, 2.2, 3), new THREE.Vector3(26, 3.6, 22), 5); S.add(this.flies.mesh);
    const mist: number[][] = [];
    for (let i = 0; i < 16; i++) {
      const f = 9 + i * 3.4 + (i % 3) * 1.7, r = ((i * 7.3) % 11) - 5.5 + (i % 2 ? 6 : -6) * (i / 16);
      const p = at(f, r * 1.6, 0);
      mist.push([p.x, -0.6 + (i % 4) * 0.25, p.z, 14 + (i % 5) * 4, 3.2 + (i % 3) * 1.4, Math.atan2(FWD.x, FWD.z) + ((i % 5) - 2) * 0.12, 0.28 + (i % 4) * 0.06]);
    }
    this.mist = new MistSheets(mist, 9); S.add(this.mist.group);
    // light falling through the canopy behind the stone, slanting toward us
    const yaw = Math.atan2(FWD.x, FWD.z);
    this.shafts = new Shafts([
      [-6, 34, -9, 5, 40, yaw, 0.35], [2, 33, 6, 3.4, 38, yaw, 0.28], [-12, 36, 4, 6, 46, yaw, 0.4], [9, 30, -12, 3, 32, yaw, 0.3], [20, 30, 12, 2.6, 30, yaw, 0.22],
    ], new THREE.Color(0.7, 0.62, 0.62));
    S.add(this.shafts.group);
    this.bolt = new Lightning(S);
    this.bolt.onStrike = (near) => { for (const p of this.pages) p.prop.kick(0.6 + near); this.lanternKick(1.2); if (this.set && Math.random() < 0.5 && this.kingClip === 'write') this.king('gaze_down', 4); };
    this.litter = new LitterFx(CAM0.clone().addScaledVector(FWD, 6), 12, (x, z) => 0 * x * z);
    // the signing stump, the birds; the lantern hangs off the real bark (needs the trunk)
    this.signing = new LedgerSigning(); this.signing.group.position.copy(SIGN_AT); this.signing.group.rotation.y = Math.atan2(CAM0.x - SIGN_AT.x, CAM0.z - SIGN_AT.z);
    S.add(this.signing.group);
    this.birds = new Birds(S, { trees: trunks.map((t) => new THREE.Vector3(t.x, 0, t.z)), view: { pos: CAM0, fwd: FWD } });
    await Promise.all([setP, forestP, this.birds.ready]);
    this.buildLantern();
    S.updateMatrixWorld(true);
  }

  private buildLantern() {
    const L = this.lantern; L.name = 'menuLantern';
    const hook = this.surface(3.55, -0.12);
    // an iron hook driven into the bark, an arm out, the lantern on a short loop
    const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, -0.12), new THREE.Vector3(0, 0.02, 0.18), new THREE.Vector3(0, 0.08, 0.42), new THREE.Vector3(0, 0.0, 0.52)]), 16, 0.014, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x2c2724, metalness: 0.85, roughness: 0.55 }));
    arm.castShadow = true;
    const base = new THREE.Group(); base.position.copy(hook.p); base.lookAt(hook.p.clone().add(hook.n)); base.add(arm); this.scene.add(base);
    const pivot = new THREE.Vector3(0, 0, 0.52).applyMatrix4(base.matrixWorld.compose(base.position, base.quaternion, base.scale));
    L.position.copy(pivot);
    const lamp = model('lantern', { h: 0.46 }); lamp.position.y = -0.5; L.add(lamp);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 16), new THREE.MeshStandardMaterial({ color: 0x2c2724, metalness: 0.85, roughness: 0.5 }));
    ring.position.y = -0.02; L.add(ring);
    const flameM = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += position.xy * vec2(0.06, 0.1); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */`uniform float uTime; varying vec2 vUv;
        void main(){ vec2 q = vUv - vec2(0.5, 0.35); q.x += sin(uTime * 9.0 + vUv.y * 5.0) * 0.05 * vUv.y;
          float d = length(q * vec2(2.0, 1.0)); float core = smoothstep(0.3, 0.0, d); float a = smoothstep(0.5, 0.0, d);
          float glow = exp(-dot(vUv - 0.5, vUv - 0.5) * 9.0) * 0.25;
          vec3 c = mix(vec3(3.5, 1.1, 0.25), vec3(7.0, 5.0, 2.6), core); gl_FragColor = vec4(c * a + vec3(1.6, 0.8, 0.3) * glow, a + glow); }`,
    });
    this.lanternFlame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flameM); this.lanternFlame.position.y = -0.33; this.lanternFlame.frustumCulled = false; this.lanternFlame.renderOrder = 41;
    L.add(this.lanternFlame);
    this.lanternGlow = new THREE.PointLight(0xffa24a, 5, 7, 2); this.lanternGlow.position.y = -0.3; L.add(this.lanternGlow);
    this.lanternSpot = new THREE.SpotLight(0xffb066, 26, 9, 1.0, 0.75, 2); this.lanternSpot.position.y = -0.3;
    this.lanternSpot.castShadow = true; this.lanternSpot.shadow.mapSize.set(1024, 1024); this.lanternSpot.shadow.bias = -0.0004; this.lanternSpot.shadow.normalBias = 0.02; this.lanternSpot.shadow.radius = 3;
    L.add(this.lanternSpot);
    const tgt = this.surface(1.85, 0.25).p; this.lanternSpot.target.position.copy(tgt); this.scene.add(this.lanternSpot.target);
    this.scene.add(L);
  }
  private lanternKick(k: number) { this.swing.v += (Math.random() - 0.5) * 0.9 * k; if (k > 0.8) audio.sfx('creak_long', { vol: 0.25 }); }

  /** a point on the hero trunk's bark at height y, angle a (rad, + toward the camera's right): { p, n } */
  private surface(y: number, a: number) {
    const n0 = CAM0.clone().sub(HERO).setY(0).normalize();
    const n = n0.multiplyScalar(Math.cos(a)).addScaledVector(RIGHT, Math.sin(a)).normalize();
    const from = HERO.clone().addScaledVector(n, 9).setY(y);
    const trunk = this.forest?.trunks[0];
    let p = HERO.clone().addScaledVector(n, 1.4).setY(y);
    if (trunk) {
      trunk.updateMatrixWorld(true);
      this._r.set(from, n.clone().negate()); this._r.far = 12;
      const hit = this._r.intersectObject(trunk, false)[0];
      if (hit) p = hit.point.clone();
    }
    return { p, n };
  }

  // ------------------------------------------------------------------------------------------------ pages
  private async makePages() {
    // (re)made on each entry: the Continue poster depends on the suspended run
    for (const p of this.pages) p.prop.dispose();
    this.pages = [];
    const run = save.hasSuspended() ? peekSuspended() : null;
    this.hadSuspended = !!run;
    const list: { id: PageId; label: string; desc: string }[] = [];
    if (run) list.push({ id: 'continue', label: 'Continue', desc: `Captain ${run.captain?.name ?? '?'}, day ${run.day ?? 1}` });
    list.push(...ITEMS);
    // pin heights / angles on the trunk (the poster first, then the strips below it)
    let y = run ? 3.0 : 2.62;
    let n = 1;
    for (const it of list) {
      const poster = it.id === 'continue';
      const w = poster ? 0.5 : 0.66, hh = poster ? 0.67 : 0.195;
      const art = poster
        ? await wantedArt({ name: run!.captain?.name ?? 'Unknown', bounty: run!.bounty ?? 0, look: run!.captain?.look ?? null, line: `Day ${run!.day ?? 1}  ·  ${locName(run!)}`, stamp: 'AT LARGE', seed: 31 })
        : await stripArt(it.label, it.desc, 50 + n * 7, n + (run ? 1 : 0));
      const prop = new PaperProp({ w, h: hh, art, nail: true, seed: n * 3.3, tearAt: poster ? 0.12 : 0.3 });
      const a = (poster ? 0.2 : 0.3) + ((n * 37) % 7) * 0.018 - 0.05;
      const s = this.surface(y, a);
      prop.group.position.copy(s.p).addScaledVector(s.n, 0.03);
      prop.group.lookAt(s.p.clone().addScaledVector(s.n, 2));
      prop.group.rotateZ((((n * 53) % 9) - 4) * 0.012);
      prop.windK = 0.5;
      this.scene.add(prop.group);
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'menu-hit ui-block'; btn.setAttribute('aria-label', it.label);
      this.pages.push({ id: it.id, prop, btn, label: it.label, desc: it.desc, rect: { x: 0, y: 0, w: 0, h: 0, z: 0 } });
      y -= hh + (poster ? 0.12 : 0.085);
      n++;
    }
  }

  private buildDom() {
    this.root?.remove(); this.nav?.destroy();
    const root = (this.root = h('div', 'menu-root', ui.layer('mode')));
    const title = h('div', 'menu-title', root);
    h('div', 't-main', title, 'SALTCROWN');
    h('div', 't-sub', title, 'Every debt is paid. Every page can be torn.');
    this.caption = h('div', 'menu-caption', root);
    for (const p of this.pages) {
      root.appendChild(p.btn);
      p.btn.onclick = () => this.select(p);
      p.btn.onfocus = () => this.focus(p);
      p.btn.onblur = () => { if (this.focused === p) this.focus(null); };
    }
    const prompts = h('div', 'menu-prompts', root);
    prompts.append(glyph('confirm', { text: 'Choose' }), glyph('up', { text: 'Browse' }));
    h('div', 'menu-foot', root, `the Wide Brine  ·  voyages ${meta.runs}  ·  pages torn ${meta.rewinds}`);
    this.nav = new FocusNav(root, {
      autofocus: input.device === 'pad' ? this.pages[0]?.btn : false,
      onBack: () => { const q = this.pages.find((p) => p.id === 'quit'); if (q && this.focused !== q) q.btn.focus(); },
    });
  }

  private focus(p: Page | null) {
    if (this.focused === p) return;
    this.focused?.prop.hover(false);
    this.focused = p;
    if (p && !this.busy) {
      p.prop.hover(true);
      this.lanternKick(0.25);
      if (this.caption) { this.caption.replaceChildren(document.createTextNode(p.label)); h('small', '', this.caption, p.desc); this.caption.classList.add('on'); }
    } else this.caption?.classList.remove('on');
  }

  private async select(p: Page) {
    if (this.busy || !this.ready || modes.busy) return;
    this.busy = true;
    this.caption?.classList.remove('on');
    p.prop.press(); ui.sfx('click', 0.7);
    try {
      if (p.id === 'continue') {
        this.king('gaze_down', 3);
        await p.prop.turn();
        if (save.resume()) { await resumeRun('ink'); return; }
        ui.sfx('error'); p.prop.reset();
      } else if (p.id === 'new') {
        await this.newVoyage(p);
        return;
      } else if (p.id === 'codex') {
        await p.prop.turn();
        await modes.go('codex', { from: 'menu' }, { transition: 'ink' });
        return;
      } else if (p.id === 'settings') {
        await p.prop.turn();
        await openSettings();
        p.prop.reset(); p.prop.hover(false);
      } else if (p.id === 'quit') {
        const ok = await confirm({ title: 'Leave the Wide Brine?', text: 'The Ledger King keeps your place. He always does.', yes: 'Quit', no: 'Stay', danger: true });
        if (ok) { this.king('tear_page', 3); await p.prop.tear(); await new Promise((r) => setTimeout(r, 700)); this.quit(); return; }
      }
    } finally { if (modes.currentId === MODE_ID && !this.camOverride) this.busy = false; }
    this.busy = false;
    p.btn.focus();
  }

  private async newVoyage(p: Page) {
    this.king('gaze_down', 6);
    await p.prop.tear();
    // the camera goes down to the ledger on the stump
    const g = this.signing.group;
    g.updateMatrixWorld(true);
    this.camOverride = true;
    this.camGoalPos.copy(this.signing.view.pos).applyMatrix4(g.matrixWorld);
    this.camGoalLook.copy(this.signing.view.look).applyMatrix4(g.matrixWorld);
    this.root?.classList.remove('shown');
    this.nav?.destroy(); this.nav = null;
    await new Promise((r) => setTimeout(r, 1500));
    const name = await this.signing.run();
    if (name) {
      this.king('write', 0);
      await new Promise((r) => setTimeout(r, 900));
      await startVoyage(name, 'ink');
      return;
    }
    // backed out: back to the trunk, the page whole again
    this.camOverride = false; this.camGoalPos.copy(CAM0); this.camGoalLook.copy(LOOK0);
    await new Promise((r) => setTimeout(r, 900));
    p.prop.reset();
    this.buildDom(); this.root?.classList.add('shown');
    this.busy = false;
    p.btn.focus();
  }

  private quit() {
    try { window.close(); } catch { /* browsers refuse */ }
    // still here (browser tab): a farewell card; any key / click returns to the menu
    setTimeout(() => {
      if (!this.root) return;
      const f = h('div', 'menu-farewell ui-block', this.root);
      h('div', '', f, 'Fair winds, captain.');
      h('small', '', f, 'You may close this window. Any key returns to the Ledgerstone.');
      audio.music('', 2);
      const back = () => { removeEventListener('keydown', back); f.remove(); audio.music('menu'); const q = this.pages.find((x) => x.id === 'quit'); q?.prop.reset(); this.busy = false; q?.btn.focus(); };
      setTimeout(() => { addEventListener('keydown', back); f.addEventListener('click', back); }, 600);
    }, 250);
  }

  /** play a King clip; hold = seconds before he returns to writing (0 = stay) */
  private king(clip: string, hold: number) {
    if (!this.set) return;
    this.set.play(clip, { fade: 0.5 }); this.kingClip = clip;
    if (hold > 0) { const c = clip; setTimeout(() => { if (this.kingClip === c && !this.gazeK) { this.set?.play('write', { fade: 0.8 }); this.kingClip = 'write'; } }, hold * 1000); }
  }

  // ------------------------------------------------------------------------------------------------ look
  private applyLook() {
    const s = this.saved;
    s.fogK = ENV.fogK; s.mistDen = POSTU.uMistDen.value; s.mistH = POSTU.uMistH.value; s.mist = POSTU.uMist.value; s.mistCol.copy(POSTU.uMistCol.value); s.shafts = POSTU.uShafts.value; s.wet = WET.value;
    POSTU.uMistDen.value = 0.045; POSTU.uMistH.value = 3.2; POSTU.uMist.value = 1; POSTU.uMistCol.value.set(0.3, 0.35, 0.4); POSTU.uShafts.value = 0.7;
    WET.value = 0.65;
    // rain-dark, glossy stone
    for (const x of this.stoneMats) { x.m.roughness = x.r * 0.6; x.m.color.copy(x.c).multiplyScalar(0.78); }
    this.sky.setTime(19.0);
    this.weather.set('rain', 0);
  }
  private restoreLook() {
    const s = this.saved;
    ENV.fogK = s.fogK; POSTU.uMistDen.value = s.mistDen; POSTU.uMistH.value = s.mistH; POSTU.uMist.value = s.mist; POSTU.uMistCol.value.copy(s.mistCol); POSTU.uShafts.value = s.shafts; WET.value = s.wet;
    for (const x of this.stoneMats) { x.m.roughness = x.r; x.m.color.copy(x.c); }
    ENV.uLightning.value = 0;
  }

  // ------------------------------------------------------------------------------------------------ frame
  update(dt: number, realDt: number) {
    if (!this.ready) return;
    this.t += realDt;
    const t = this.t;
    (this.weather as unknown as { nextBolt: number }).nextBolt = Infinity;
    ENV.fogK = 0.32;
    // camera: intro glide, slow drift, mouse / stick parallax
    const m = input.mouse;
    const look = input.axis2('look');
    const px = clamp(m.ndcX + look.x, -1, 1), py = clamp(m.ndcY - look.y, -1, 1);
    if (Math.abs(m.dx) + Math.abs(m.dy) > 0.5 || look.x * look.x + look.y * look.y > 0.05) this.lastMove = t;
    this.par.x = damp(this.par.x, px, 1.8, realDt); this.par.y = damp(this.par.y, py, 1.8, realDt);
    this.intro = Math.min(1, this.intro + realDt / 5.5);
    const ik = 1 - Math.pow(1 - this.intro, 3);
    const goalP = this._v.copy(this.camGoalPos);
    if (!this.camOverride) {
      goalP.addScaledVector(RIGHT, Math.sin(t * 0.05) * 0.55 + this.par.x * 0.32).addScaledVector(UP, Math.sin(t * 0.071) * 0.12 + this.par.y * 0.16).addScaledVector(FWD, Math.sin(t * 0.031) * 0.7);
    }
    const kPos = this.camOverride ? 1.6 : 0.9 + ik * 1.6;
    this.camPos.x = damp(this.camPos.x, goalP.x, kPos, realDt); this.camPos.y = damp(this.camPos.y, goalP.y, kPos, realDt); this.camPos.z = damp(this.camPos.z, goalP.z, kPos, realDt);
    const gl = this.camGoalLook;
    const lx = gl.x + (this.camOverride ? 0 : RIGHT.x * this.par.x * 1.1), ly = gl.y + (this.camOverride ? 0 : this.par.y * 0.6), lz = gl.z + (this.camOverride ? 0 : RIGHT.z * this.par.x * 1.1);
    this.camLook.x = damp(this.camLook.x, lx, kPos * 1.2, realDt); this.camLook.y = damp(this.camLook.y, ly, kPos * 1.2, realDt); this.camLook.z = damp(this.camLook.z, lz, kPos * 1.2, realDt);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    if (this.camera.aspect !== innerWidth / innerHeight) { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }
    // world
    this.sky.update(dt, this.camera);
    this.weather.update(dt, this.camera);
    if (this.set) { this.set.update(dt); this.gaze(realDt); }
    this.forest?.update(dt);
    this.flies.update(t); this.flies.strength = 0.85;
    this.mist.update(t, this.camera, 1);
    this.shafts.update(t); this.shafts.strength = 0.05 + ENV.uLightning.value * 0.4;
    if (this.set) this.bolt.update(dt, this.camera, this.set.seat);
    this.litter.update(dt, this.weather.wind, { leaves: 0.7, rain: 0.9 });
    this.birds?.update(dt, this.camera);
    this.signing.update(dt, this.camera);
    // lantern: a pendulum nudged by gusts
    const sw = this.swing;
    sw.v += (-sw.a * 9 - sw.v * 0.6 + (ENV.gust ?? 0) * Math.sin(t * 1.3) * 0.6) * dt; sw.a += sw.v * dt;
    this.lantern.rotation.set(sw.a * 0.6, 0, sw.a);
    const fl = 1 + Math.sin(t * 13.1) * 0.06 + Math.sin(t * 27.7) * 0.04 + Math.sin(t * 3.3) * 0.05;
    this.lanternSpot.intensity = 26 * fl; this.lanternGlow.intensity = 5 * fl;
    (this.lanternFlame.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    // pages + their hit boxes
    const z = ui.zoom || 1;
    for (const p of this.pages) {
      p.prop.update(realDt);
      const r = p.prop.screenRect(this.camera, p.rect);
      const pad = 6, s = p.btn.style;
      const L = `${((r.x - pad) / z).toFixed(0)}px`, T = `${((r.y - pad) / z).toFixed(0)}px`, W = `${((r.w + pad * 2) / z).toFixed(0)}px`, H = `${((r.h + pad * 2) / z).toFixed(0)}px`;
      if (s.left !== L) s.left = L; if (s.top !== T) s.top = T; if (s.width !== W) s.width = W; if (s.height !== H) s.height = H;
    }
    if (this.caption && this.focused) {
      const r = this.focused.rect;
      this.caption.style.left = `${((r.x + r.w + 26) / z).toFixed(0)}px`; this.caption.style.top = `${((r.y + r.h * 0.5 - 22) / z).toFixed(0)}px`;
    }
    audio.listener(this.camera.position, this.camera);
    audio.ambience('forest', 0.55); audio.ambience('rain', 0.75); audio.ambience('birds', 0.18);
    fx.update(dt, this.camera);
  }

  /** the King's head follows the cursor (or the focused page) while you move; he writes again when you stop */
  private gaze(dt: number) {
    const set = this.set!; const head = set.king?.part('head');
    if (!head || !head.parent) return;
    const moving = this.t - this.lastMove < 4.5 || !!this.focused;
    if (moving && this.kingClip === 'write' && !this.busy) { set.play('gaze_down', { fade: 0.7 }); this.kingClip = 'gaze_down'; }
    if (!moving && this.kingClip === 'gaze_down' && this.t - this.lastMove > 7 && !this.busy) { set.play('write', { fade: 1 }); this.kingClip = 'write'; }
    this.gazeK = damp(this.gazeK, moving && this.kingClip === 'gaze_down' ? 1 : 0, 2.2, dt);
    if (this.gazeK < 0.01) return;
    // target: along the pointer ray (or the focused page), at a sensible depth
    const eye = set.eyes(this._eye);
    if (this.focused && input.device === 'pad') this.gazeGoal.copy(this.focused.prop.group.position);
    else {
      const dir = this._dir.set(this.par.x, this.par.y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      this.gazeGoal.copy(this.camera.position).addScaledVector(dir, this.camera.position.distanceTo(eye) * 0.7);
    }
    this.gazeAt.lerp(this.gazeGoal, 1 - Math.exp(-dt * 3));
    head.parent.getWorldQuaternion(this._q2);
    const qw = this._q.copy(this._q2).multiply(head.quaternion);
    const fw = this._fw.set(0, 0, 1).applyQuaternion(qw);
    const want = this._dir.copy(this.gazeAt).sub(eye).normalize();
    // clamp to a cone round the animated forward
    const ang = fw.angleTo(want), maxA = 0.6;
    if (ang > maxA) want.lerp(fw, 1 - maxA / ang).normalize();
    const rot = this._q3.setFromUnitVectors(fw, want);
    rot.slerp(this._qI, 1 - this.gazeK);
    head.quaternion.copy(this._q2.invert().multiply(rot).multiply(qw));
  }

  exit() {
    this.ready = false;
    this.nav?.destroy(); this.nav = null;
    this.root?.remove(); this.root = null; this.caption = null; this.focused = null;
    this.restoreLook();
    fx.clear();
  }
}

function xz(v: THREE.Vector3) { return { x: v.x, z: v.z }; }
function locName(run: { location?: { kind: string; id: string } }) {
  const l = run.location; if (!l) return 'the Wide Brine';
  if (l.kind === 'island') return l.id.split('_').map((s) => s[0].toUpperCase() + s.slice(1)).join(' ');
  return 'the Cradle Shoals';
}

export default () => new MenuMode();
