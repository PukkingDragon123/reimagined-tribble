// Dev gallery for the UI kit over a scenic sea: #dev=uikit&page=<id>
//   pages: deck (HUD composition), kit (buttons / tabs / list / grid / tooltip), gauges (bars / glyphs / controls /
//   tokens), art (the crafted object kit: board skins, plaques, tags), paper (scrolls / posters / toasts), talk (dialogue), wheel (radial + world labels), log (pause +
//   settings; &view=settings), notice (modals; &open=name), icons, live (physical
//   objects + float icons; &kick=1 sets them swinging), wipes (transitions; &run=ink|paper|fade). &hold=1 keeps toasts
//   up (screenshots). LB / RB or Q / E switch pages.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { G } from '../../core/state';
import { ITEMS } from '../../data/items';
import { INTRO } from '../../data/story';
import { ISLAND, type IslandDef } from '../../data/islands';
import type { DialogueLine } from '../../data/types';
import {
  ui, h, button, panel, tabs, list, grid, tip, showTip, hideTip, bar, slider, toggle, selector, field, ticker, toast, confirm, nameEntry, modal,
  dialogue, scroll, poster, radial, worldLabel, clearWorldLabels, hudResources, crewToken, cooldownOverlay, transition, inkFlood, pauseMenu,
  glyph, keyGlyph, padGlyph, icon, FocusNav, type Tabs, type InkFlood, type WorldLabel,
  hangAnchor, hangLantern, compassDial, bottleBob, floatIcon, ITEM_ICONS, GLYPH_ICONS, HW_SPRITES, PROMPT_ICONS, promptURL, type LiveObject,
  type PanelSkin, type ButtonStyle,
} from '../../ui';

import { PROMPT_WIDE } from '../../ui/gen/iconList';
const PROMPT_WIDE_SET = new Set<string>(PROMPT_WIDE as readonly string[]);

export const MODE_ID = 'uikit';
const worldMods = import.meta.glob(['../../gfx/sky.ts', '../../gfx/ocean.ts', '../../gfx/props.ts', '../../gfx/island/builder.ts', '../../gfx/island/mercy.ts']);
interface IslandLike { finish(): { group: THREE.Group }; sea: { x: number; z: number; r: number; rz: number; rot: number; shelf: number } }
interface SkyLike { update(dt: number, cam: THREE.Camera): void; setTime?(h: number): void; timeSpeed?: number }
interface OceanLike { update(dt: number, cam: THREE.Camera): void; setIslands?(l: { x: number; z: number; r: number; rz?: number; rot?: number; shelf?: number }[]): void; float?(o: THREE.Object3D, opts?: object): unknown }

const PAGES = [
  { id: 'deck', label: 'Deck', icon: 'ship' }, { id: 'kit', label: 'Kit', icon: 'sword' }, { id: 'gauges', label: 'Gauges', icon: 'heart' },
  { id: 'paper', label: 'Paper', icon: 'bounty' }, { id: 'talk', label: 'Dialogue', icon: 'talk' }, { id: 'wheel', label: 'Wheel', icon: 'compass' },
  { id: 'log', label: 'Logbook', icon: 'codex' }, { id: 'notice', label: 'Notices', icon: 'scroll' }, { id: 'art', label: 'Art', icon: 'feather' },
  { id: 'icons', label: 'Icons', icon: 'star' }, { id: 'live', label: 'Live objects', icon: 'anchor' }, { id: 'wipes', label: 'Wipes', icon: 'fire' },
];

const CSS = `
.uk { position: absolute; inset: 0; pointer-events: none; }
.uk-top { position: absolute; right: 20px; top: 12px; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; pointer-events: auto; z-index: 2; }
.uk-top .tabs { height: 52px; }
.uk.pg-deck .uk-top { top: 74px; }
.uk-top .tabs .tab { padding: 0 10px 4px; }
.uk-top .tabs .tab .icon { margin: 0; }
.uk-name { font-family: var(--font-title); font-size: 16px; line-height: 16px; color: #ffd44a; text-shadow: 0 1px 1px #140a06, 0 2px 3px rgba(0, 0, 0, .75), 0 0 8px rgba(0, 0, 0, .35); padding-right: 12px; }
.uk-brand { position: absolute; right: 22px; bottom: 16px; font-family: var(--font-caps); font-size: 10px; line-height: 10px; letter-spacing: 3px; color: rgba(242, 230, 207, .55); text-shadow: 0 1px 1px rgba(0, 0, 0, .85), 0 2px 5px rgba(0, 0, 0, .5); }
.uk-page { position: absolute; inset: 0; }
.uk-cols { position: absolute; left: 0; right: 0; top: 92px; display: flex; justify-content: center; align-items: flex-start; gap: 34px; padding: 0 24px; }
.uk-row { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-bottom: 16px; }
.uk-col { display: flex; flex-direction: column; gap: 16px; }
.uk-cap { font-family: var(--font-caps); font-size: 10px; line-height: 10px; letter-spacing: 2px; text-transform: uppercase; color: #c8b08e; margin: 2px 0 10px; text-shadow: 0 1px 1px rgba(0, 0, 0, .85), 0 2px 5px rgba(0, 0, 0, .5); }
.parch .uk-cap, .on-paper .uk-cap { color: #8a5a34; text-shadow: none; }
.uk-glyphs { display: flex; flex-wrap: wrap; gap: 14px 16px; align-items: center; }
.uk-glyphs .glyph .gl-text { font-size: 16px; }
.uk-abil { position: absolute; left: 50%; bottom: 26px; display: flex; gap: 10px; transform: translateX(-50%); pointer-events: auto; }
.uk-abil .slot { width: 72px; height: 72px; }
.uk-abil .slot .icon { width: 48px !important; height: 48px !important; }
.uk-abil .slot .glyph { position: absolute; left: -6px; top: -8px; }
.uk-crew { position: absolute; left: 36px; bottom: 44px; display: flex; align-items: flex-end; gap: 18px; pointer-events: auto; }
.uk-unit { display: flex; flex-direction: column; gap: 8px; padding: 14px 18px 16px; margin-left: 10px; margin-bottom: 4px; background: var(--tex-leather-black) 0 0 / 512px 512px;
  box-shadow: inset 0 0 0 2px rgba(173, 120, 38, .5), 0 6px 1px rgba(0, 0, 0, .4), 0 12px 20px rgba(0, 0, 0, .4); }
.uk-unit .un-name { font-family: var(--font-title); font-size: 16px; line-height: 16px; color: #ffd44a; text-shadow: 0 1px 1px rgba(0, 0, 0, .85), 0 2px 5px rgba(0, 0, 0, .5); display: flex; justify-content: space-between; gap: 20px; }
.uk-unit .un-name span { color: #c8b08e; font-family: var(--font-pixel); font-size: 13px; }
.uk-board { position: relative; padding: 26px 30px 34px; background: var(--tex-oak) 0 0 / 512px 512px; border: 20px solid transparent; border-image: var(--frame-wood) 40 / 20px round; box-shadow: var(--shadow-3);
  display: flex; gap: 26px; align-items: flex-start; }
.uk-sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 18px; }
.uk-sw { display: flex; flex-direction: column; gap: 6px; }
.uk-sw > div { height: 96px; box-shadow: 0 4px 1px rgba(0, 0, 0, .4); }
.uk-sw > span { font-family: var(--font-pixel); font-size: 13px; line-height: 13px; color: var(--cream); text-shadow: 0 1px 1px rgba(0, 0, 0, .85), 0 2px 5px rgba(0, 0, 0, .5); }
.uk-frames { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; margin-top: 22px; }
.uk-frames > div { position: relative; height: 110px; display: grid; place-items: center; font-family: var(--font-pixel); font-size: 13px; color: var(--cream); text-shadow: 0 1px 1px rgba(0, 0, 0, .85), 0 2px 5px rgba(0, 0, 0, .5); }
.uk-icons { display: grid; grid-template-columns: repeat(auto-fill, 96px); gap: 10px 6px; justify-content: center; }
.uk-icons-s { grid-template-columns: repeat(auto-fill, 84px); }
.panel.dark .uk-ic span, .panel.wood .uk-ic span { color: #d8c49c; }
.uk-txt { margin: 0; font-family: var(--font-title); font-size: 16px; line-height: 24px; color: var(--cream); text-shadow: 0 1px 1px rgba(0, 0, 0, .8); }
.uk-desk { display: flex; align-items: center; gap: 18px; }
.uk-dialbox { display: flex; flex-direction: column; align-items: center; }
.uk-dialbox .lv { position: relative; }
.uk-fis { flex: 1; display: flex; flex-wrap: nowrap; justify-content: center; gap: 2px; padding-top: 6px; }
.panel.uk-dark > .pn-board > .pn-body { filter: brightness(.55); transition: filter .5s; }
.panel > .pn-board > .pn-body { transition: filter .5s; }
.uk-ic { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 2px; }
.uk-ic span { font-family: var(--font-pixel); font-size: 13px; line-height: 13px; color: var(--ink-2); max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uk-scrollbox { position: absolute; left: 0; right: 0; top: 92px; bottom: 0; overflow: auto; padding: 0 40px 40px; pointer-events: auto; }
.uk-wipes { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
.uk-ticks { display: flex; gap: 26px; align-items: center; }
.uk-ticks .ticker { font-family: var(--font-pixel); font-size: 26px; line-height: 26px; color: #ffd44a; text-shadow: 0 1px 1px #140a06, 0 2px 3px rgba(0, 0, 0, .75), 0 0 8px rgba(0, 0, 0, .35); }
.uk-tokens { display: flex; gap: 22px; padding: 14px 0 28px; }
.uk-slots { display: flex; gap: 10px; }
`;

const SAMPLE: DialogueLine[] = [
  { who: 'narrator', text: 'The Soggy Biscuit noses into the shallows of Mercy Rock. A lighthouse leans over the water like an old man over a soup.' },
  { who: 'wake', text: '...third one this month. You lot keep washing up like driftwood with opinions.' },
  { who: 'cap', text: 'You\'re him. Ambrose Greywake. The Saltcrown.' },
  { who: 'dumpling', text: 'Hrrmf.', sfx: 'burp' },
  { who: 'wake', text: 'I\'m a retired turnip enthusiast with a bad knee. What do you want, sprout?', choices: INTRO.lines.find((l) => l.choices)?.choices },
  { who: 'wake', text: '...Hah. Hahah. HAAH! Fine. Land one honest hit on me before sunset, and I\'ll teach you something worth knowing.' },
];

class UIKit implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.3, 3000);
  private root!: HTMLElement; private pageEl!: HTMLElement; private nameEl!: HTMLElement;
  private sky: SkyLike | null = null; private ocean: OceanLike | null = null; private built = false;
  private barrel = new THREE.Group(); private isle = new THREE.Group(); private wreck = new THREE.Group();
  private nav: FocusNav | null = null; private tabs: Tabs | null = null;
  private page = 'deck'; private params: Record<string, string> = {};
  private cleanups: (() => void)[] = [];
  private t = 0; private fallbackSea: THREE.Mesh | null = null;

  async enter(p: Record<string, string> = {}) {
    this.params = p;
    if (!document.getElementById('uikit-css')) { const st = document.createElement('style'); st.id = 'uikit-css'; st.textContent = CSS; document.head.appendChild(st); }
    if (!this.built) await this.buildWorld();
    this.root = h('div', 'uk', ui.layer('mode'));
    const top = h('div', 'uk-top', this.root);
    this.tabs = tabs(PAGES.map((x) => ({ id: x.id, label: '', icon: x.icon })), (id) => this.show(id), { active: PAGES.some((x) => x.id === p.page) ? p.page : 'deck', parent: top });
    PAGES.forEach((x) => { const b = this.tabs!.button(x.id); if (b) tip(b, x.label); });
    this.nameEl = h('div', 'uk-name', top);
    h('div', 'uk-brand', this.root, 'SALTCROWN  UI KIT');
    this.pageEl = h('div', 'uk-page', this.root);
    this.nav = new FocusNav(this.root, { onTab: (d) => this.tabs?.next(d) });
    engine.letterbox(false);
  }
  exit() { this.teardown(); this.nav?.destroy(); this.nav = null; this.root?.remove(); }
  update(dt: number, realDt: number) {
    this.t += realDt;
    const k = this.t * 0.05;
    this.camera.position.set(Math.sin(k) * 1.5, 5.2 + Math.sin(this.t * 0.4) * 0.15, 24);
    this.camera.lookAt(0, 3.2, -40);
    this.sky?.update(dt, this.camera); this.ocean?.update(dt, this.camera);
    if (!this.ocean) { this.barrel.position.y = Math.sin(this.t * 1.3) * 0.25; this.barrel.rotation.z = Math.sin(this.t * 0.9) * 0.12; }
    if (this.fallbackSea) (this.fallbackSea.material as THREE.ShaderMaterial).uniforms.uT.value = this.t;
  }

  // ------------------------------------------------------------ world
  private async buildWorld() {
    this.built = true;
    this.camera.position.set(0, 5.2, 24); this.camera.lookAt(0, 3.2, -40);
    if (this.params.bg === 'flat') { this.fallback(); this.scene.add(new THREE.HemisphereLight(0xa8d4ff, 0xd8b484, 0.9)); return; } // light page for slow machines
    try {
      const skyM = (await worldMods['../../gfx/sky.ts']()) as { createSky: (s: THREE.Scene, o?: object) => SkyLike };
      const ocM = (await worldMods['../../gfx/ocean.ts']()) as { createOcean: (s: THREE.Scene, o?: object) => OceanLike };
      this.sky = skyM.createSky(this.scene, { time: 16.6 }); this.sky.setTime?.(16.6); if (this.sky.timeSpeed != null) this.sky.timeSpeed = 0;
      this.ocean = ocM.createOcean(this.scene);
    } catch (e) { console.warn('[uikit] sea/sky unavailable, painted backdrop instead', e); this.sky = null; this.ocean = null; this.fallback(); }
    await this.buildBackdrop();
    try { this.ocean?.float?.(this.barrel, {}); } catch { /* optional */ }
    if (!this.sky) {
      this.scene.add(new THREE.HemisphereLight(0xa8d4ff, 0xd8b484, 0.9));
      const sun = new THREE.DirectionalLight(0xffe0b0, 2); sun.position.set(-30, 40, 20); this.scene.add(sun);
    }
  }
  /** Mercy Rock (GFX-WORLD island kit, far detail) with its lighthouse turned to camera, a wreck and a barrel
   *  for the world labels. All optional: a missing or changed module only leaves that piece out. */
  private async buildBackdrop() {
    const at = { x: -84, z: -215 };
    try {
      const [bm, mm] = (await Promise.all([worldMods['../../gfx/island/builder.ts'](), worldMods['../../gfx/island/mercy.ts']()])) as [
        { IslandBuilder: new (def: IslandDef, detail: 'near' | 'far') => IslandLike }, { mercyRock: (b: IslandLike) => void }];
      const B = new bm.IslandBuilder(ISLAND.mercy_rock, 'far'); mm.mercyRock(B);
      this.isle.add(B.finish().group);
      const s = B.sea; // island-local; the island is turned half a circle so its lighthouse cliffs face the camera
      this.ocean?.setIslands?.([{ x: at.x - s.x, z: at.z - s.z, r: s.r, rz: s.rz, rot: s.rot, shelf: s.shelf }]);
    } catch (e) { console.warn('[uikit] island kit unavailable', e); }
    this.isle.position.set(at.x, 0, at.z); this.isle.rotation.y = Math.PI; this.scene.add(this.isle);
    try {
      const pm = (await worldMods['../../gfx/props.ts']()) as { prop: (name: string, o?: object) => THREE.Group };
      this.wreck.add(pm.prop('wreck_mast', { seed: 3 }));
      const boat = pm.prop('rowboat', { seed: 5 }); boat.position.set(2.6, -0.5, 1.8); boat.rotation.set(0.35, 0.9, 2.75); this.wreck.add(boat); // capsized
      const brl = pm.prop('barrel', { seed: 2 }); brl.rotation.z = Math.PI / 2; brl.position.y = -0.45; this.barrel.add(brl);
    } catch (e) { console.warn('[uikit] props unavailable', e); }
    this.wreck.position.set(26, -1.2, -52); this.wreck.rotation.y = -0.5; this.scene.add(this.wreck);
    this.barrel.position.set(5.5, 0, 6); this.scene.add(this.barrel);
  }
  private fallback() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ float t = clamp(normalize(vP).y * 3.0, 0.0, 1.0); vec3 c = mix(vec3(1.0, 0.72, 0.45), vec3(0.32, 0.52, 0.78), pow(t, 0.6)); gl_FragColor = vec4(c, 1.0); }' }));
    this.scene.add(sky);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000, 1, 1), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 } }, vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uT; varying vec3 vW; void main(){ float d = length(vW.xz); float w = sin(vW.x * 0.08 + uT) * sin(vW.z * 0.11 - uT * 0.7); vec3 c = mix(vec3(0.05, 0.32, 0.42), vec3(0.6, 0.62, 0.6), smoothstep(200.0, 1400.0, d)); c += step(0.86, w) * 0.12; gl_FragColor = vec4(c, 1.0); }' }));
    sea.rotation.x = -Math.PI / 2; this.scene.add(sea); this.fallbackSea = sea;
  }

  // ------------------------------------------------------------ pages
  private teardown() {
    for (const f of this.cleanups.splice(0)) { try { f(); } catch (e) { console.error(e); } }
    hideTip(); clearWorldLabels(); dialogue.abort(); radial.close();
    if (pauseMenu.isOpen) pauseMenu.close();
    for (const l of ['hud', 'panel', 'modal', 'toast', 'dialogue']) ui.clear(l);
    this.pageEl?.replaceChildren();
  }
  private show(id: string) {
    this.teardown(); this.page = id; this.root?.classList.toggle('pg-deck', id === 'deck');
    const P = PAGES.find((x) => x.id === id); this.nameEl.textContent = P ? P.label : id;
    const fn: Record<string, () => void> = {
      deck: () => this.deck(), kit: () => this.kit(), gauges: () => this.gauges(), paper: () => this.paper(), talk: () => this.talk(), wheel: () => this.wheel(),
      log: () => this.log(), notice: () => this.notice(), art: () => this.art(), icons: () => this.icons(), live: () => this.live(), wipes: () => this.wipes(),
    };
    (fn[id] || fn.deck)();
  }
  private hold() { return this.params.hold === '1' ? 600000 : undefined; }
  private later(ms: number, f: () => void) { const t = setTimeout(f, ms); this.cleanups.push(() => clearTimeout(t)); }

  /** HUD composition over the sea */
  private deck() {
    const hud = ui.layer('hud');
    const res = hudResources(hud, ['gold', 'bounty', 'day', 'food', 'water']); this.cleanups.push(() => res.destroy());
    const crew = h('div', 'uk-crew', hud);
    const capName = G?.captain?.name || 'Wren';
    const t1 = crewToken({ name: capName, hp: 112, maxHp: 140, key: '1', color: '#e0b070', parent: crew }); t1.setSelected(true);
    const t2 = crewToken({ name: 'Dumpling', hp: 150, maxHp: 220, key: '2', color: '#f4a3a8', parent: crew });
    const mate = G?.crew?.[0]?.name || 'Pim'; const t3 = crewToken({ name: mate, hp: 30, maxHp: 120, key: '3', color: '#8cc0ff', status: ['bleed', 'stun'], parent: crew });
    void t2; void t3;
    const unit = h('div', 'uk-unit', crew); const nm = h('div', 'un-name', unit, capName); h('span', '', nm, 'Lv 3 Captain');
    bar('hp', { value: 112, max: 140, width: 300, parent: unit }); bar('stamina', { value: 64, max: 100, segments: 5, width: 300, parent: unit }); bar('energy', { value: 35, max: 100, width: 300, parent: unit });
    const ab = h('div', 'uk-abil', hud);
    const ABIL: [string, number, number][] = [['sword', 0, 0], ['fire', 0.62, 4.8], ['gun', 0.2, 1.4], ['fist', 0, 0]];
    ABIL.forEach(([ic, f, s], i) => {
      const sl = h('button', 'slot focusable ui-block', ab); sl.type = 'button'; sl.style.cssText = 'position:relative;display:grid;place-items:center;border:0;padding:0;';
      sl.classList.add('uk-s'); sl.appendChild(icon(ic, 48)); sl.appendChild(keyGlyph(String(i + 1), { cls: 'kbm-only' }));
      const cd = cooldownOverlay(sl); cd.set(f, s);
      tip(sl, { title: ['Cutlass Flurry', 'Big Belch', 'Pistol Shot', 'Haymaker'][i], icon: ic, kind: 'Card', body: ['Three quick slashes. The last one staggers.', 'Dumpling inhales. Everyone else should exhale.', 'One shot, one prayer.', 'A punch with your whole lunch behind it.'][i], stats: [{ icon: 'energy', text: String([0, 3, 1, 2][i]) }, { icon: 'sword', text: String([12, 40, 18, 22][i]) }] });
    });
    // grid look for the ability slots
    ab.classList.add('grid'); ab.style.display = 'flex';
    this.labels();
    const ms = this.hold();
    this.later(300, () => toast('+120 G', 'gold', { sub: 'Sold 4 barrels of salted fish', ms }));
    this.later(700, () => toast('Found 3 Hardtack', 'good', { icon: 'biscuit', ms }));
    this.later(1100, () => toast('Woolwyrm', 'codex', { sub: 'Fat sheep-dragon. Do not feed after midnight.', ms }));
    this.later(1500, () => toast('Dead or alive: 1,250 G', 'bounty', { ms }));
  }
  private labels() {
    const ls: WorldLabel[] = [];
    ls.push(worldLabel(this.barrel, 'Loot', { kind: 'prompt', action: 'interact', offset: [0, 1.6, 0] }));
    ls.push(worldLabel(this.isle, 'Mercy Rock', { kind: 'name', offset: [0, 34, 0], color: '#ffd44a' }));
    ls.push(worldLabel(this.wreck, 'Wreck of the Pelican', { kind: 'tag', offset: [0, 9, 0] }));
    this.cleanups.push(() => ls.forEach((l) => l.remove()));
  }

  /** buttons, tabs, list, grid, tooltip */
  private kit() {
    const cols = h('div', 'uk-cols', this.pageEl);
    // plates
    const a = panel({ title: 'Quartermaster', icon: 'anchor', skin: 'wood', width: 470, parent: cols, flow: 'static', nav: false });
    const b1 = h('div', 'uk-row', a.body);
    button('Set Sail', undefined, { style: 'brass', icon: 'ship', parent: b1, glyph: 'confirm' });
    button('Cargo', undefined, { style: 'wood', icon: 'chest', parent: b1 });
    const b2 = h('div', 'uk-row', a.body);
    button('Fire!', undefined, { style: 'red', icon: 'cannon', parent: b2 });
    button('Haggle', undefined, { style: 'paper', icon: 'coin', parent: b2 });
    const b3 = h('div', 'uk-row', a.body); h('div', 'uk-cap', b3, 'small, square, locked');
    const b4 = h('div', 'uk-row', a.body);
    button('Buy', undefined, { style: 'brass', size: 'sm', parent: b4 }); button('Sell', undefined, { style: 'wood', size: 'sm', parent: b4 }); button('Scuttle', undefined, { style: 'red', size: 'sm', parent: b4 });
    for (const ic of ['map', 'gear', 'codex']) button('', undefined, { style: 'wood', square: true, icon: ic, parent: b4 });
    const b5 = h('div', 'uk-row', a.body);
    button('Locked', undefined, { style: 'brass', icon: 'lock', parent: b5, disabled: true });
    button('Raise the Jolly', undefined, { style: 'brass', size: 'lg', parent: a.body, wide: true });
    // stores
    const b = panel({ title: "Ship's Stores", icon: 'chest', skin: 'parch', width: 500, parent: cols, flow: 'static', nav: false });
    const tb = tabs([{ id: 'hold', label: 'Hold', icon: 'chest' }, { id: 'galley', label: 'Galley', icon: 'food' }, { id: 'arms', label: 'Armoury', icon: 'sword' }], () => {}, { parent: b.body });
    tb.el.style.margin = '-6px -10px 6px';
    const ids = Object.keys(ITEMS).slice(0, 15);
    const g = grid(ids.map((id, i) => ({ id, icon: ITEMS[id].icon, qty: [3, 12, 1, 5, 2, 1, 40, 7, 1, 2, 9, 1, 3, 1, 4][i], rarity: i === 3 ? 'rare' : i === 6 ? 'epic' : 'common', tip: { title: ITEMS[id].name, icon: ITEMS[id].icon, kind: ITEMS[id].kind, body: ITEMS[id].desc, stats: [{ icon: 'gold', text: ITEMS[id].value + ' G' }] } })), { cols: 6, slots: 18, parent: b.body, selected: ids[4] });
    h('div', 'uk-cap', b.body, 'orders (ink links)').style.marginTop = '18px';
    const orders = h('div', 'uk-col', b.body); orders.style.gap = '0';
    button('Chart a course', undefined, { style: 'ink', icon: 'compass', parent: orders });
    button('Ration the biscuits', undefined, { style: 'ink', icon: 'biscuit', parent: orders });
    this.later(450, () => { const c = g.cell(ids[4]); if (c && this.page === 'kit') showTip(g.items[4].tip!, c); });
    // roster
    const c = panel({ title: 'Roster', icon: 'crew', skin: 'dark', width: 400, parent: cols, flow: 'static', nav: false, straps: true });
    const names = [G?.captain?.name || 'Wren', ...(G?.crew || []).map((m) => m.name), 'Dumpling'];
    list(names.slice(0, 6).map((n, i) => ({ id: 'c' + i, label: n, sub: ['Captain (Allegedly)', 'Cook', 'Navigator', 'Gunner', 'Lookout', 'Woolwyrm'][i] || 'Deckhand', icon: i === names.length - 1 ? 'paw' : i === 0 ? 'helm' : 'crew', value: 'Lv ' + (3 - (i % 3)), dim: i === 4 })), { parent: c.body, selected: 'c0' });
    this.nav?.focus(this.pageEl.querySelector<HTMLElement>('.btn'), false);
  }

  /** bars, glyph sets, controls, tickers, tokens */
  private gauges() {
    const cols = h('div', 'uk-cols', this.pageEl);
    const a = panel({ title: 'Vitals', icon: 'heart', skin: 'dark', width: 420, parent: cols, flow: 'static', nav: false, straps: true });
    h('div', 'uk-cap', a.body, 'segmented bars');
    const bars = h('div', 'uk-col', a.body); bars.style.gap = '12px';
    const hp = bar('hp', { value: 96, max: 140, width: 340, parent: bars });
    bar('stamina', { value: 3, max: 5, segments: 5, width: 340, parent: bars, text: false });
    bar('energy', { value: 40, max: 100, width: 340, parent: bars });
    bar('xp', { value: 70, max: 100, width: 340, parent: bars });
    bar('hull', { value: 300, max: 400, width: 340, parent: bars });
    bar('enemy', { value: 22, max: 100, width: 340, parent: bars, low: 0.3 });
    bar('hp', { value: 30, max: 100, size: 'sm', width: 200, parent: bars });
    let k = 0; const iv = setInterval(() => { k++; hp.set(k % 3 === 0 ? 140 : hp.value - 26); }, 1600); this.cleanups.push(() => clearInterval(iv));
    h('div', 'uk-cap', a.body, 'tickers').style.marginTop = '18px';
    const tk = h('div', 'uk-ticks', a.body);
    const gEl = h('span', '', tk); const gold = ticker(gEl, 1250, { sound: null }); gEl.prepend(icon('gold', 32));
    const bEl = h('span', '', tk); bEl.style.color = '#ff9a80'; const bty = ticker(bEl, 30000, {}); bEl.prepend(icon('bounty', 32));
    const iv2 = setInterval(() => { gold.set(gold.value + (Math.random() < 0.6 ? 120 : -75)); bty.set(bty.value + 5000); }, 2200); this.cleanups.push(() => clearInterval(iv2));
    // prompts
    const b = panel({ title: 'Prompts', icon: 'gear', skin: 'wood', width: 500, parent: cols, flow: 'static', nav: false });
    h('div', 'uk-cap', b.body, 'keyboard + mouse');
    const kb = h('div', 'uk-glyphs', b.body);
    for (const [l, t] of [['E', 'Talk'], ['Space', 'Dodge'], ['Shift', 'Block'], ['Esc', 'Pause'], ['1', ''], ['Tab', ''], ['Home', '']]) kb.appendChild(keyGlyph(l, { text: t || undefined }));
    for (const l of ['LMB', 'RMB', 'MMB']) kb.appendChild(glyph({ kind: 'mouse', label: l }, { text: l === 'LMB' ? 'Attack' : l === 'RMB' ? 'Order' : '' }));
    for (const l of ['↑', '←', '→']) kb.appendChild(keyGlyph(l));
    h('div', 'uk-cap', b.body, 'xbox').style.marginTop = '16px';
    const xb = h('div', 'uk-glyphs', b.body);
    for (const l of ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'LS', 'RS', 'View', 'Menu', 'D↑', 'D↓', 'D←', 'D→']) xb.appendChild(padGlyph(l, 'xbox'));
    h('div', 'uk-cap', b.body, 'playstation').style.marginTop = '16px';
    const ps = h('div', 'uk-glyphs', b.body);
    for (const l of ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3', 'Share', 'Options']) ps.appendChild(padGlyph(l, 'ps'));
    h('div', 'uk-cap', b.body, 'large').style.marginTop = '16px';
    const lg = h('div', 'uk-row', b.body); lg.append(keyGlyph('E', { size: 'l' }), padGlyph('A', 'xbox', { size: 'l' }), padGlyph('△', 'ps', { size: 'l' }), glyph({ kind: 'mouse', label: 'LMB' }, { size: 'l' }));
    // controls + tokens
    const c = panel({ title: 'Settings', icon: 'feather', skin: 'parch', width: 460, parent: cols, flow: 'static', nav: false });
    slider('Music', 0.7, () => {}, { parent: c.body });
    toggle('Bloom', true, () => {}, { parent: c.body });
    toggle('Film grain', false, () => {}, { parent: c.body });
    selector('Shadows', [{ v: 0, label: 'Off' }, { v: 1, label: 'Soft' }, { v: 2, label: 'Sharp' }], 2, () => {}, { parent: c.body });
    field({ value: 'Wren', placeholder: 'Name', max: 16, parent: c.body }).el.style.margin = '8px 0 18px';
    h('div', 'uk-cap', c.body, 'crew tokens, cooldowns');
    const tks = h('div', 'uk-tokens', c.body);
    crewToken({ name: 'Wren', hp: 120, maxHp: 140, key: '1', parent: tks }).setSelected(true);
    crewToken({ name: 'Pim', hp: 40, maxHp: 120, key: '2', status: ['bleed'], parent: tks });
    const dn = crewToken({ name: 'Ossa', hp: 0, maxHp: 90, key: '3', parent: tks }); dn.setDown(true); dn.setStatus(['skull']);
    const sl = h('div', 'uk-slots grid', c.body); sl.style.display = 'flex';
    [0.75, 0.4, 0].forEach((f, i) => { const s = h('button', 'slot focusable', sl); s.type = 'button'; s.appendChild(icon(['fire', 'gun', 'fist'][i], 32)); cooldownOverlay(s).set(f, f * 6); });
  }

  /** scrolls, posters, toasts */
  private paper() {
    const L = this.pageEl;
    const q = scroll({ title: 'The Turnip Debt', kind: 'quest', width: 360, parent: L, x: 40, y: 100 });
    q.para('Grandpa Wake owes the harbourmaster eleven turnips, a goat and an apology. He would like you to deliver one of those.');
    q.objectives([{ text: 'Find the harbourmaster', done: true }, { text: 'Deliver the turnips (0/11)' }, { text: 'Do not mention the goat' }]);
    q.reward({ gold: 120, items: [{ icon: 'egg', label: 'Pickled Egg' }] });
    q.unroll();
    const d = scroll({ title: 'Articles of Accord', kind: 'deal', width: 360, parent: L, x: Math.max(1160, (L.clientWidth || innerWidth) - 450), y: 300, seed: 3 });
    d.terms(['The Gull keeps the eastern lanes.', 'The Biscuit keeps its sails.', 'Neither party mentions the parrot.']);
    d.signature(['R. Marrowby', G?.captain?.name || 'Wren']);
    this.later(250, () => d.unroll());
    const board = h('div', '', L); board.style.cssText = 'position:absolute;left:50%;top:110px;transform:translateX(-50%);display:flex;gap:26px;align-items:flex-start;';
    const p1 = poster({ name: G?.captain?.name || 'Wren', reward: 1250, label: 'the Azure Admiralty', parent: board, tilt: -1.5 });
    const p2 = poster({ name: 'Rook Marrowby', reward: 48000, sub: 'THE GILDED GULL', parent: board, tilt: 2, seed: 9 });
    const col = h('div', 'uk-col', board); col.style.gap = '24px';
    const p3 = poster({ name: 'Dumpling', reward: 3, size: 'sm', parent: col, state: 'stitched', tilt: 3, label: 'Day 4' });
    poster({ name: 'Grandpa Wake', reward: 0, size: 'sm', parent: col, stamp: 'RETIRED', tilt: -2, label: 'Day 1' });
    void p3;
    this.later(1600, () => { if (this.page === 'paper') p2.setState('torn'); });
    this.later(2200, () => { if (this.page === 'paper') p1.setReward(30000); });
    this.cleanups.push(() => { q.destroy(); d.destroy(); });
    const ms = this.hold();
    this.later(500, () => toast('The harbourmaster wants a word', 'info', { ms }));
    this.later(900, () => toast('Pim is bleeding', 'bad', { icon: 'bleed', ms }));
  }

  /** dialogue (loops) */
  private talk() {
    let alive = true; this.cleanups.push(() => { alive = false; });
    const loop = async () => { while (alive) { await dialogue.play(SAMPLE, { vars: { cap: G?.captain?.name || 'Wren' } }); if (!alive) break; await new Promise((r) => setTimeout(r, 900)); } };
    loop();
    if (this.params.skip) this.later(200, () => { for (let i = 0; i < +this.params.skip; i++) setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true })), i * 160); });
  }

  /** radial wheel + world labels */
  private wheel() {
    this.labels();
    const items = [
      { id: 'attack', label: 'Attack', icon: 'sword', sub: 'Sic \'em' }, { id: 'follow', label: 'Follow', icon: 'paw', sub: 'Heel, Dumpling' },
      { id: 'defend', label: 'Defend', icon: 'shield', sub: 'Sit on that spot' }, { id: 'distract', label: 'Distract', icon: 'morale', sub: 'Be adorable at them' },
      { id: 'move', label: 'Move to', icon: 'flag', sub: 'Waddle over there' }, { id: 'protect', label: 'Protect captain', icon: 'helm', sub: 'Guard the captain' },
      { id: 'belch', label: 'Big Belch', icon: 'fire', sub: 'One fireball, five surprises' }, { id: 'retreat', label: 'Retreat', icon: 'anchor', sub: 'Back to the boat', disabled: true },
    ];
    let alive = true; this.cleanups.push(() => { alive = false; radial.close(); });
    const loop = async () => { while (alive) { const r = await radial.open(items, { title: 'Command Dumpling', selected: 'belch' }); if (!alive) break; if (r) toast(`Dumpling: ${items.find((i) => i.id === r)?.label}`, 'info', { icon: 'paw' }); await new Promise((res) => setTimeout(res, 700)); } };
    loop();
  }

  /** pause logbook */
  private log() {
    const box = h('div', 'uk-wipes', this.pageEl);
    button('Open the logbook', () => pauseMenu.open(), { style: 'brass', icon: 'codex', parent: box, glyph: 'pause' });
    button('Settings only', () => pauseMenu.openSettings(), { style: 'wood', icon: 'gear', parent: box }).style.marginLeft = '16px';
    this.later(150, () => { if (this.params.view === 'settings') pauseMenu.open('settings'); else pauseMenu.open(); });
  }

  /** modal notices */
  private notice() {
    const box = h('div', 'uk-wipes', this.pageEl);
    const run = async (k: string) => {
      if (k === 'name') { const n = await nameEntry({ title: 'Name your captain', text: 'Sign the ship\'s articles.', value: G?.captain?.name || '', max: 16, random: () => ['Wren', 'Marlow', 'Tamsin', 'Corvo', 'Isolde', 'Bram'][Math.floor(Math.random() * 6)] }); if (n) toast(`Signed: ${n}`, 'good', { icon: 'feather' }); }
      else if (k === 'custom') await modal({ title: 'Bounty Raised', text: 'The Admiralty has noticed you.', build: (card, close) => { card.appendChild(poster({ name: G?.captain?.name || 'Wren', reward: 4000, size: 'sm' }).el); const r = h('div', 'm-btns', card); r.style.marginTop = '20px'; r.appendChild(button('Splendid', () => close(true), { style: 'brass' })); } });
      else { const ok = await confirm({ title: 'Abandon ship?', text: 'The run is kept: pick it up again from the main menu.', yes: 'Quit', no: 'Stay', danger: true }); toast(ok ? 'You would have quit' : 'Staying aboard', ok ? 'bad' : 'good'); }
    };
    button('Confirm', () => run('confirm'), { style: 'red', parent: box });
    button('Name entry', () => run('name'), { style: 'brass', icon: 'feather', parent: box }).style.marginLeft = '16px';
    button('Custom', () => run('custom'), { style: 'wood', icon: 'bounty', parent: box }).style.marginLeft = '16px';
    this.later(150, () => run(this.params.open || 'confirm'));
  }

  /** the crafted object kit: every board skin, plaque style, tag and frame (src/ui/craft) */
  private art() {
    const sc = h('div', 'uk-scrollbox ui-block', this.pageEl);
    const brd = h('div', 'uk-board', sc); brd.style.flexDirection = 'column';
    h('div', 'uk-cap', brd, 'crafted 3D objects: pixel-painted matte slabs, coloured ink, lit, on springs and hinges');
    const row = (gap = 34) => { const r = h('div', '', brd); r.style.cssText = `display:flex;flex-wrap:wrap;align-items:flex-start;gap:${gap}px;width:1400px;padding:26px 10px 18px`; return r; };
    const boards = row(40);
    const SK: [PanelSkin, string, string][] = [['wood', 'Plank board', 'walnut planks, oak rails'], ['oak', 'Oak board', 'mitred walnut frame'], ['dark', 'Tarred board', 'pitch-black deck wood'], ['parch', 'Parchment', 'pinned, torn, foxed'],
      ['blueprint', 'Blueprint', 'the shipwright\'s sheet'], ['leather', 'Leather', 'stitched, brass corners'], ['stone', 'Slate', 'chiselled border'], ['glass', 'Sailcloth', 'hemmed canvas']];
    for (const [sk, t, sub] of SK) { const p = panel({ skin: sk, title: t, width: 300, height: 170, parent: boards, flow: 'static', nav: false, parallax: 0 }); h('div', '', p.body, sub); void p.open(); }
    h('div', 'uk-cap', brd, 'plaques (buttons): mounted, or hung on rope (hover them: they swing)').style.marginTop = '10px';
    const btns = row();
    (['brass', 'wood', 'red', 'iron', 'gold', 'leather', 'black', 'teal', 'paper'] as ButtonStyle[]).forEach((st, i) => button(st[0].toUpperCase() + st.slice(1), () => {}, { style: st, hang: i % 2 === 0, parent: btns, icon: i % 3 === 0 ? 'anchor' : undefined }));
    h('div', 'uk-cap', brd, 'tags on twine (toasts)').style.marginTop = '10px';
    const tags = row();
    for (const k of ['info', 'good', 'bad', 'gold', 'bounty', 'codex'] as const) { const t = toast(k === 'gold' ? '+120 G' : k === 'bad' ? 'The powder is wet' : 'A tag on twine', k, { ms: 600000 }); tags.appendChild(t); }
  }


  /** every icon: studio stills of the items, the glyphs cast in brass and printed in ink, the hardware */
  private icons() {
    const sc = h('div', 'uk-scrollbox ui-block', this.pageEl);
    const sec = (title: string, ic: string, skin: 'wood' | 'parch' | 'dark', names: readonly string[], make: (n: string) => HTMLElement, cls = '') => {
      const pn = panel({ title, icon: ic, skin, parent: sc, flow: 'static', nav: false, parallax: 0 });
      pn.el.style.margin = '26px auto 0'; pn.el.style.width = '1500px';
      const g = h('div', 'uk-icons ' + cls, pn.body);
      for (const n of names) { const c = h('div', 'uk-ic', g); c.appendChild(make(n)); h('span', '', c, n); }
    };
    sec('Cargo: studio stills of real models', 'chest', 'dark', ITEM_ICONS, (n) => icon(n, 64));
    sec('Cast brass: game-icons.net reliefs', 'gear', 'wood', GLYPH_ICONS, (n) => icon(n, 48, { glyph: true }), 'uk-icons-s');
    sec('Printed: the same glyphs as ink stamps', 'feather', 'parch', GLYPH_ICONS, (n) => icon(n, 40, { finish: 'ink' }), 'uk-icons-s');
    sec('Hardware', 'anchor', 'dark', HW_SPRITES, (n) => { const e = h('span', 'icon'); e.style.cssText = `width:64px;height:64px;background-image:var(--spr-${n})`; return e; });
    sec('Input prompts: typewriter keys, mouse, pad buttons', 'gamepad', 'wood', PROMPT_ICONS, (n) => { const e = h('span', 'icon'); const w = PROMPT_WIDE_SET.has(n) ? 96 : 48; e.style.cssText = `width:${w}px;height:48px;background-image:url("${promptURL(n, 48)}")`; return e; });
  }

  /** physical UI objects and float icons (live 3D, spring physics) */
  private live() {
    const L = this.pageEl; const objs: LiveObject[] = []; const fis: { destroy(): void }[] = [];
    const cols = h('div', 'uk-cols', L); cols.style.gap = '46px';
    // the anchor hangs from the bottom rail of the ship's board
    const a = panel({ title: 'The Soggy Biscuit', icon: 'ship', skin: 'wood', width: 380, parent: cols, flow: 'static', nav: false, parallax: 0 });
    h('p', 'uk-txt', a.body, 'Riding at anchor off Mercy Rock. Wind fair from the south-west; the crew restless and the biscuits soggy.');
    h('div', 'uk-cap', a.body, 'brush it / click it / drag it').style.marginTop = '14px';
    // the desk: compass + float icons
    const b = panel({ title: "Captain's Desk", icon: 'compass', skin: 'parch', width: 960, parent: cols, flow: 'static', nav: false, parallax: 0 });
    const row = h('div', 'uk-desk', b.body);
    const dialBox = h('div', 'uk-dialbox', row);
    const dial = compassDial({ parent: dialBox, size: 230, label: 'Chart a course', tip: { title: 'Chart a course', body: 'The needle follows your hand. Click: spin it.' } }); objs.push(dial);
    h('div', 'uk-cap', dialBox, 'the needle follows the pointer');
    const fiBox = h('div', 'uk-fis', row);
    const FI: [string, string, string, number][] = [['chest', 'Hold', 'chest_open', 0.95], ['pocket_watch', 'Ledger', 'ui_tick', 0.15], ['magnifier', 'Codex', 'page_turn', 0.3], ['goblets', 'Tavern', 'glass_clink', 0.4], ['lifebuoy', 'Crew', 'rope_creak', 0.2]];
    const icons = FI.map(([m, n, snd, yaw]) => { const f = floatIcon({ model: m, name: n, parent: fiBox, size: 116, sound: snd, pose: { yaw }, onClick: () => toast(n, 'info') }); fis.push(f); return f; });
    icons[0].setBadge(3); icons[4].lock(true);
    h('div', 'uk-cap', b.body, 'float icons: they bob and turn; hover lifts and tilts them to the pointer; press squashes').style.marginTop = '4px';
    // the night watch: a lantern on a chain over a leather board
    const c = panel({ title: 'Night Watch', icon: 'eye', skin: 'dark', width: 340, height: 440, parent: cols, flow: 'static', nav: false, parallax: 0 });
    h('div', 'uk-cap', c.body, 'click to light / douse').style.cssText = 'position:absolute;left:0;right:0;bottom:16px;text-align:center;margin:0';
    // mount once the boards have their size
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.page !== 'live') return;
      objs.push(hangAnchor({ parent: a.el, x: a.el.offsetWidth / 2, y: a.el.offsetHeight - 6, label: 'Weigh anchor', tip: { title: 'Weigh anchor', body: 'Set sail. (Or swing it about: it is heavy.)' }, onClick: () => toast('Anchors aweigh!', 'good', { icon: 'anchor' }) }));
      objs.push(hangLantern({ parent: c.el, x: c.el.offsetWidth / 2, y: 92, label: 'Lantern', onToggle: (on) => c.el.classList.toggle('uk-dark', !on) }));
      objs.push(bottleBob({ parent: L, size: 230, label: 'A message in a bottle', tip: { title: 'A letter', body: 'Something bobs in the swell. Click to fish it out.' }, onClick: () => toast('A letter from Grandpa Wake', 'codex', { sub: '"Pickled eggs. Bring some." That is the whole letter.' }) }));
      const bt = objs[objs.length - 1].el; bt.style.left = '1560px'; bt.style.top = '800px';
      if (this.params.kick) this.later(Math.max(50, +this.params.kick), () => objs.forEach((o) => o.kick(1.2)));
    }));
    (window as unknown as { __live?: object }).__live = { objs, fis };
    this.cleanups.push(() => { objs.forEach((o) => o.destroy()); fis.forEach((f) => f.destroy()); delete (window as unknown as { __live?: object }).__live; });
  }

  /** transitions */
  private wipes() {
    const box = h('div', 'uk-wipes', this.pageEl);
    const go = async (k: 'fade' | 'ink' | 'paper') => { await transition('cover', k); await new Promise((r) => setTimeout(r, 350)); await transition('reveal', k); };
    button('Fade', () => go('fade'), { style: 'wood', parent: box });
    button('Ink', () => go('ink'), { style: 'brass', icon: 'feather', parent: box }).style.marginLeft = '16px';
    button('Paper', () => go('paper'), { style: 'wood', icon: 'scroll', parent: box }).style.marginLeft = '16px';
    button('Codex ink', (e) => { const f: InkFlood = inkFlood({ origin: { x: e.clientX, y: e.clientY } }); f.cover().then(() => new Promise((r) => setTimeout(r, 300))).then(() => f.reveal()).then(() => f.destroy()); }, { style: 'red', icon: 'codex', parent: box }).style.marginLeft = '16px';
    const run = this.params.run as 'fade' | 'ink' | 'paper' | undefined;
    if (run) this.later(400, () => go(run));
    if (this.params.ink) { const f = inkFlood({ seed: 4 }); f.draw(+this.params.ink); this.cleanups.push(() => f.destroy()); }
  }
}

export default () => new UIKit();
