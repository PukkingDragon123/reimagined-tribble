// Pause menu + Settings: the captain's logbook. A leather-bound book drops in, the cover swings open on its
// spine, the left page lists Resume / Settings / Quit, the right page shows the run (ship, day, gold, bounty,
// crew). Settings turn the page: categories on the left, controls on the right (LB / RB or Q / E switch),
// every field of core/settings.ts. Game time freezes (engine.slowmo) and music ducks while it is open.
//   in a gameplay mode's update():  if (pauseMenu.poll()) return;     // Esc / Start opens it
//   pauseMenu.open() / close() / isOpen;  pauseMenu.openSettings()   // e.g. from the main menu
import { engine } from '../core/engine';
import { audio } from '../core/audio';
import { input, type Action } from '../core/input';
import { modes } from '../core/modes';
import { settings, type Settings } from '../core/settings';
import { save } from '../core/save';
import { G } from '../core/state';
import { ui, h } from './ui';
import { Prop } from './craft/stage';
import { logbook, desk } from './craft/things';
import { icon } from './icons';
import { button } from './button';
import { glyph } from './glyph';
import { FocusNav, uiBlocked } from './nav';
import { slider, toggle, selector } from './controls';
import { tabs, type Tabs } from './tabs';
import { confirm } from './modal';
import { sheetURL } from './textures';
import { poster } from './poster';
import { dialogue } from './dialogue';

type View = 'menu' | 'settings';
type Cat = 'audio' | 'video' | 'gameplay' | 'controls';
const CATS: { id: Cat; label: string; icon: string }[] = [
  { id: 'audio', label: 'Audio', icon: 'bell' }, { id: 'video', label: 'Video', icon: 'eye' },
  { id: 'gameplay', label: 'Gameplay', icon: 'compass' }, { id: 'controls', label: 'Controls', icon: 'gear' },
];
const CONTROL_LIST: [Action, string][] = [
  ['attack', 'Move / Attack'], ['dodge', 'Dodge'], ['block', 'Block'], ['interact', 'Interact'], ['companion', 'Command Dumpling'],
  ['wheel', 'Command wheel'], ['cycleNext', 'Next crew'], ['card1', 'Card 1'], ['retreat', 'Retreat'], ['tactical', 'Tactical zoom'], ['map', 'Map'], ['pause', 'Pause'],
];

class PauseMenu {
  isOpen = false;
  /** what Quit does (default: suspend the run and go to 'menu') */
  onQuit: (() => void) | null = null;
  private root: HTMLElement | null = null; private book!: HTMLElement; private left!: HTMLElement; private right!: HTMLElement;
  private nav: FocusNav | null = null; private view: View = 'menu'; private cat: Cat = 'audio'; private tabs: Tabs | null = null;
  private standalone = false; private busy = false;

  constructor() { dialogue.pauseHook = () => this.open(); }

  /** Call from a gameplay mode's update: opens on Esc / Start. Returns true while the menu is open (skip gameplay). */
  poll(): boolean {
    if (!this.isOpen && input.pressed('pause') && !uiBlocked() && !modes.busy) this.open();
    return this.isOpen;
  }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  open(view: 'menu' | 'settings' = 'menu') { if (this.isOpen || this.busy) return; this.standalone = false; this.show(view); }
  /** Open straight on the settings pages (closing returns to the caller, no Quit). */
  openSettings() { if (this.isOpen || this.busy) return; this.standalone = true; this.show('settings'); }

  private show(view: View) {
    this.isOpen = true; this.view = view;
    if (!this.standalone) engine.slowmo(0, 1e9);
    audio.duck(true); ui.sfx('open', 0.8);
    const root = (this.root = h('div', 'pause ui-block', ui.layer('pause')));
    const veil = h('div', 'ui-veil', root);
    new Prop(veil, desk(), { hover: false, pad: 0, shadow: false });
    const book = (this.book = h('div', 'book', root));
    h('div', 'bk-back', book);
    h('i', 'bk-ribbon', book);
    const pages = h('div', 'bk-pages', book);
    const pl = h('div', 'bk-page l on-paper', pages), pr = h('div', 'bk-page r on-paper', pages);
    new Prop(book, logbook({ pages: [pl, pr] }), { hover: false, pad: { t: 16, r: 26, b: 40, l: 18 }, shadow: { x: 10, y: 18, blur: 16, a: 0.6 } });
    this.left = h('div', 'bk-in', pl); this.right = h('div', 'bk-in', pr);
    h('i', 'bk-gutter', pages);
    for (const c of ['tl', 'tr', 'bl', 'br']) h('i', 'bk-corner ' + c, book);
    const cover = h('div', 'bk-cover', book); h('div', 'bk-cover-title', cover, "Captain's Log"); h('i', 'bk-cover-crest', cover);
    this.nav = new FocusNav(root, { onBack: () => this.back(), onTab: (d) => this.tabs?.next(d), onMenu: () => this.close() });
    this.render(true);
    requestAnimationFrame(() => root.classList.add('on'));
  }
  async close() {
    if (!this.isOpen || this.busy) return;
    this.busy = true;
    const root = this.root!; this.nav?.destroy(); this.nav = null; this.tabs = null;
    root.classList.remove('on'); root.classList.add('leave'); ui.sfx('close', 0.7);
    if (!this.standalone) engine.slowmo(1, 0);
    audio.duck(false);
    await new Promise((r) => setTimeout(r, 380));
    root.remove(); this.root = null; this.isOpen = false; this.busy = false;
  }
  private back() {
    if (this.view === 'settings' && !this.standalone) { this.turn('menu'); return; }
    this.close();
  }
  private turn(v: View) {
    if (this.busy) return; this.view = v; ui.sfx('page', 0.8);
    const flip = h('div', 'bk-flip' + (v === 'menu' ? ' back' : ''), this.book.querySelector('.bk-pages')!);
    void pageTex(v === 'menu' ? 0 : 1).then((u) => { flip.style.backgroundImage = `url("${u}")`; });
    setTimeout(() => this.render(), 180);
    setTimeout(() => flip.remove(), 520);
  }

  // ------------------------------------------------------------ pages
  private render(first = false) {
    const L = this.left, R = this.right; L.replaceChildren(); R.replaceChildren(); this.tabs = null;
    this.book.classList.toggle('settings', this.view === 'settings');
    if (this.view === 'menu') this.menuPages(); else this.settingsPages();
    const f = this.root!.querySelector<HTMLElement>('.bk-page.l .btn, .bk-page.r .ctl');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), first ? 420 : 30);
  }
  private menuPages() {
    const L = this.left, R = this.right;
    const t = h('div', 'bk-title', L); h('b', '', t, 'C'); t.append("aptain's Log");
    h('div', 'bk-date', L, G ? `Day ${G.day}  -  ${G.location.kind === 'sea' ? 'at sea' : G.location.id.replace(/_/g, ' ')}` : 'Day 1  -  the Cradle Shoals');
    h('div', 'bk-rule', L);
    const m = h('div', 'bk-menu', L);
    button('Resume', () => this.close(), { style: 'ink', icon: 'anchor', parent: m, sound: 'confirm' });
    button('Settings', () => this.turn('settings'), { style: 'ink', icon: 'gear', parent: m });
    button('Quit to Menu', () => this.quit(), { style: 'ink', icon: 'flag', parent: m, sound: 'back' });
    const hint = h('div', 'bk-hint', L); hint.append(glyph('pause', { text: 'Resume' }), glyph('confirm', { text: 'Select' }));
    const tuck = h('div', 'bk-tuck', L); // the captain's own bounty poster, tucked into the log
    poster({ name: G?.captain?.name || 'Captain', reward: G?.bounty ?? 0, size: 'sm', tilt: 6, seed: 5, label: G ? `Day ${G.day}` : '', parent: tuck });
    h('i', 'bk-clip', tuck);
    // right page: the run at a glance
    h('div', 'bk-head', R, G ? G.ship.name : 'The Soggy Biscuit');
    const stats = h('div', 'bk-stats', R);
    const stat = (ic: string, label: string, v: string) => { const r = h('div', 'bk-stat', stats); r.appendChild(icon(ic, 32)); h('span', 'bk-sl', r, label); h('b', '', r, v); };
    stat('gold', 'Gold', (G?.gold ?? 0).toLocaleString('en-US') + ' G');
    stat('bounty', 'Bounty', (G?.bounty ?? 0).toLocaleString('en-US'));
    stat('food', 'Food', String(G?.food ?? 0));
    stat('water', 'Water', String(G?.water ?? 0));
    h('div', 'bk-sub', R, 'Crew');
    const crew = h('div', 'bk-crew', R);
    const names = G ? [G.captain.name, ...G.crew.filter((c) => !c.dead).map((c) => c.name)] : ['You'];
    for (const n of names.slice(0, 8)) { const r = h('div', 'bk-cm', crew); r.appendChild(icon(n === names[0] ? 'helm' : 'crew', 16)); h('span', '', r, n); }
    if (G?.companions?.length) for (const a of G.companions.slice(0, 3)) { const r = h('div', 'bk-cm', crew); r.appendChild(icon('paw', 16)); h('span', '', r, a.name); }
    h('div', 'bk-sub', R, 'Ledger');
    const led = h('div', 'bk-ledger', R);
    const tally = (label: string, v: number) => { const c = h('div', 'bk-tally', led); h('b', '', c, String(v)); h('span', '', c, label); };
    const st = G?.stats; tally('Battles', st?.battles ?? 0); tally('Ships taken', st?.shipsStolen ?? 0); tally('Treasure', st?.treasure ?? 0); tally('Rewinds', st?.rewinds ?? 0);
    if (G?.deals?.length) {
      h('div', 'bk-sub', R, 'Open deals');
      for (const d of G.deals.slice(0, 2)) { const r = h('div', 'bk-deal', R); r.appendChild(icon('scroll', 16)); h('span', '', r, `${d.with}: ${d.terms}${d.dueDay ? `  (day ${d.dueDay})` : ''}`); }
    }
    h('div', 'bk-quote', R, '"Every debt is paid. Every page can be torn."');
  }
  private settingsPages() {
    const L = this.left, R = this.right;
    const t = h('div', 'bk-title', L); h('b', '', t, 'S'); t.append('ettings');
    h('div', 'bk-rule', L);
    const m = h('div', 'bk-menu cats', L);
    for (const c of CATS) {
      const b = button(c.label, () => this.tabs?.set(c.id), { style: 'ink', icon: c.icon, parent: m, sound: 'tab' });
      b.dataset.cat = c.id; b.classList.toggle('cur', c.id === this.cat);
    }
    button(this.standalone ? 'Close' : 'Back', () => this.back(), { style: 'ink', icon: 'arrowL', parent: m, sound: 'back', cls: 'bk-back-btn' });
    const hint = h('div', 'bk-hint', L); hint.append(glyph('tabL'), glyph('tabR', { text: 'Section' }), glyph('cancel', { text: 'Back' }));
    this.tabs = tabs(CATS, (id) => this.fillCat(id as Cat), { active: this.cat, parent: R, cls: 'bk-tabs', hints: false });
    h('div', 'bk-rows', R);
  }
  private fillCat(c: Cat) {
    this.cat = c;
    for (const b of this.left.querySelectorAll<HTMLElement>('[data-cat]')) b.classList.toggle('cur', b.dataset.cat === c);
    const box = this.right.querySelector<HTMLElement>('.bk-rows'); if (!box) return;
    box.replaceChildren(); box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
    const S = settings.data; const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => settings.set(k, v);
    const pct = (v: number) => Math.round(v * 100) + '%';
    if (c === 'audio') {
      h('div', 'sect', box, 'Volume');
      slider('Master', S.master, set('master'), { parent: box, fmt: pct });
      slider('Music', S.music, set('music'), { parent: box, fmt: pct });
      slider('Effects', S.sfx, set('sfx'), { parent: box, fmt: pct });
      slider('Ambience', S.ambience, set('ambience'), { parent: box, fmt: pct });
      slider('Voices', S.voice, set('voice'), { parent: box, fmt: pct });
    } else if (c === 'video') {
      h('div', 'sect', box, 'Display');
      toggle('Fullscreen', !!document.fullscreenElement || S.fullscreen, (v) => { settings.set('fullscreen', v); if (v && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else if (!v && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }, { parent: box });
      selector('Render scale', [0.5, 0.75, 1, 1.25, 1.5].map((v) => ({ v, label: Math.round(v * 100) + '%' })), S.renderScale, set('renderScale'), { parent: box });
      selector('Shadows', [{ v: 0 as 0 | 1 | 2, label: 'Off' }, { v: 1 as 0 | 1 | 2, label: 'Soft' }, { v: 2 as 0 | 1 | 2, label: 'Sharp' }], S.shadows, set('shadows'), { parent: box });
      h('div', 'sect', box, 'Effects');
      toggle('Bloom', S.bloom, set('bloom'), { parent: box });
      toggle('Film grain', S.filmGrain, set('filmGrain'), { parent: box });
      toggle('Show FPS', S.showFps, set('showFps'), { parent: box });
    } else if (c === 'gameplay') {
      h('div', 'sect', box, 'Feel');
      toggle('Screen shake', S.screenShake, set('screenShake'), { parent: box });
      slider('Shake strength', S.shakeScale, set('shakeScale'), { parent: box, min: 0, max: 2, step: 0.1, fmt: pct });
      toggle('Damage numbers', S.damageNumbers, set('damageNumbers'), { parent: box });
      h('div', 'sect', box, 'Story');
      toggle('Subtitles', S.subtitles, set('subtitles'), { parent: box });
      slider('Text speed', S.textSpeed, set('textSpeed'), { parent: box, min: 0.5, max: 3, step: 0.25, fmt: (v) => v.toFixed(2).replace(/0$/, '') + 'x' });
    } else {
      h('div', 'sect', box, 'Prompts');
      selector('Button prompts', [{ v: 'auto' as Settings['glyphs'], label: 'Automatic' }, { v: 'kbm' as Settings['glyphs'], label: 'Keyboard' }, { v: 'xbox' as Settings['glyphs'], label: 'Xbox' }, { v: 'ps' as Settings['glyphs'], label: 'PlayStation' }], S.glyphs, set('glyphs'), { parent: box });
      h('div', 'sect', box, 'Bindings');
      const list = h('div', 'bk-binds', box);
      for (const [a, label] of CONTROL_LIST) { const r = h('div', 'bk-bind', list); h('span', '', r, label); r.appendChild(glyph(a)); }
    }
  }
  private async quit() {
    const ok = await confirm({ title: 'Abandon ship?', text: 'The run is kept: pick it up again from the main menu.', yes: 'Quit', no: 'Stay', danger: true });
    if (!ok) return;
    if (this.onQuit) { await this.close(); this.onQuit(); return; }
    save.suspend();
    await this.close();
    if (modes.has('menu')) modes.go('menu', undefined, { transition: 'ink' });
  }
}
export const pauseMenu = new PauseMenu();

/** a page is 530 x 666 css px: 265 x 333 art px at exactly 2x; each side its own sheet (no twin stains) */
function pageTex(side: 0 | 1) { return sheetURL(265, 333, { tone: 'log', edge: 'clean', seed: 41 + side * 17, stains: 3, vignette: 0.7 }); }
