// CODEX: black knowledge floods into themed environments. Each category is its own lit diorama (harbour dusk, below
// decks, jungle clearing, sandbar, admiralty hall, merchant's back room, the ink void under the Ledgerstone); ink
// spills from the chosen tab, covers the screen and drains away into the new set. The entry's real model rises out of
// an ink pool onto a turned-stone plinth; pages not yet inked (meta.codex) stand as glossy ink silhouettes.
// KBM: Q/E or click tabs, arrows / click rows, Enter inspect, drag to turn, wheel or +/- zoom, Esc back.
// Pad: LB/RB tabs, d-pad rows, A inspect, RS turn (x) + scroll the page (y), LT/RT zoom, B back.
// params: { cat?: CodexCat, id?: string (entry id), all?: '1' (dev: everything inked), from?: string }
import * as THREE from 'three';
import type { Mode } from '../core/modes';
import { modes } from '../core/modes';
import { engine } from '../core/engine';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { G } from '../core/state';
import { clamp, damp } from '../core/util';
import { ENV } from '../gfx/sky';
import { POSTU } from '../gfx/postfx';
import { model, loadModel, isModel } from '../gfx/models';
import { buildCharacter, type Character } from '../chars/character';
import { buildCreature, type Creature } from '../chars/creatures';
import { ui, h, FocusNav, glyph, padGlyph, tabs, list, panel, inkFlood, toast, type Tabs, type List, type Panel, type ListItem } from '../ui';
import { CODEX, CODEX_BY_ID, CODEX_CATS, codexKnown, syncCodex, type CodexCat, type CodexEntry } from '../data/codex';
import { Diorama, THEMES, inkify } from './menu/diorama';
import './menu/sounds';
import './menu/menu.css';

export const MODE_ID = 'codex';

const FOV = 30;
const TAN = Math.tan(((FOV / 2) * Math.PI) / 180);
/** panel layout (CSS px at 1080p): the diorama is framed in the gap between the list and the page */
const LIST_X = 56, PAGE_R = 56;
/** panel widths scale down on narrow screens so the diorama always keeps a gap */
const listW = (uw: number) => Math.round(clamp(uw * 0.225, 290, 430));
const pageW = (uw: number) => Math.round(clamp(uw * 0.31, 380, 600));
const AMBS = ['waves_shore', 'market', 'ship_creak', 'ocean', 'forest', 'birds', 'wind', 'fire', 'tavern', 'night', 'rain'];
const SINGULAR: Record<CodexCat, string> = { races: 'Race', crew: 'Crew', creatures: 'Creature', islands: 'Island', factions: 'Faction', items: 'Item', legends: 'Legend' };
const LOCK_HINT: Record<CodexCat, string> = {
  races: 'Sail with one of them and the ink will remember.',
  crew: 'Sign them aboard, and their page writes itself.',
  creatures: 'Meet one, in the wild or at your side.',
  islands: 'Make landfall there.',
  factions: 'Cross their path. They will make sure of it.',
  items: 'Carry one in your hold.',
  legends: 'Some stories are only told after the first tear.',
};
/** what each personality does when inspected */
const EMOTE: Record<string, string> = { proud: 'pose', cocky: 'flex', serious: 'serious', guard: 'salute', aloof: 'shrug', nervous: 'wave', lazy: 'shrug', hyper: 'cheer', sly: 'laugh', cute: 'wave', feral: 'flex', robot: 'salute' };
const sec = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));

interface Subject {
  entry: CodexEntry; root: THREE.Group; locked: boolean;
  char: Character | null; crea: Creature | null;
  h: number; r: number; rise: number; sink: number; baseYaw: number;
  dispose(): void;
}

class CodexMode implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.05, 300);
  private dio: Diorama | null = null;
  private ready = false; private entering = false; private token = 0; private showToken = 0; private catToken = 0;
  private cat: CodexCat = 'races';
  private entry: CodexEntry | null = null;
  private all = false; private fresh = new Set<string>();
  private subject: Subject | null = null; private leaving: Subject[] = [];
  private root: HTMLElement | null = null; private nav: FocusNav | null = null;
  private tabsC: Tabs | null = null; private listC: List | null = null;
  private listPanel: Panel | null = null; private page: Panel | null = null; private pageBody: HTMLElement | null = null;
  private inkLayer: HTMLElement | null = null; private stageEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null; private blurbEl: HTMLElement | null = null;
  private queued: string | null = null; private queueT = 0;
  // turntable + camera
  private yaw = 0; private yawV = 0; private zoom = 1; private zoomGoal = 1;
  private drag: { id: number; x: number; t: number } | null = null; private idleT = 0;
  private camT = new THREE.Vector3(0, 1, 0); private camTGoal = new THREE.Vector3(0, 1, 0);
  private camD = 5; private camDGoal = 5; private camAz = 0; private orbitCam = false;
  private par = new THREE.Vector2(); private t = 0; private viewKey = ''; private gapFrac = 0.4;
  private saved = { fog: new THREE.Color(), key: new THREE.Color(), light: 0, mist: 0, shafts: 0 };
  private _v = new THREE.Vector3(); private _seat = new THREE.Vector3();

  // ------------------------------------------------------------------------------------------------ enter / exit
  async enter(params?: Record<string, unknown>) {
    this.ready = false; this.entering = true; this.token++;
    const p = params ?? {};
    this.all = p.all === '1' || p.all === true;
    try { this.fresh = new Set(syncCodex(G)); } catch { this.fresh = new Set(); }
    const want = typeof p.id === 'string' ? CODEX_BY_ID[p.id] : undefined;
    this.cat = want?.cat ?? (typeof p.cat === 'string' && p.cat in THEMES ? (p.cat as CodexCat) : this.cat);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    if (!this.dio) { this.dio = new Diorama(this.scene); this.scene.add(this.camera); }
    this.saveLook();
    this.buildDom();
    await this.dio.apply(this.cat, 5);
    this.applyTheme();
    const first = want?.id ?? this.firstOf(this.cat);
    this.fillList(this.cat, first);
    await this.show(first, true);
    this.snapCamera();
    audio.music('codex');
    this.entering = false; this.ready = true;
    this.root?.classList.add('shown');
    requestAnimationFrame(() => this.listC?.row(first)?.focus({ preventScroll: false }));
    void this.listPanel?.open(); void this.page?.open();
    if (this.fresh.size) setTimeout(() => toast(this.fresh.size === 1 ? 'A new page in the Codex' : `${this.fresh.size} new pages in the Codex`, 'codex'), 900);
  }

  exit() {
    this.ready = false; this.token++; this.showToken++; this.catToken++;
    this.nav?.destroy(); this.nav = null;
    this.listPanel?.destroy(); this.page?.destroy(); this.listPanel = this.page = null;
    this.root?.remove(); this.root = null;
    this.subject?.dispose(); this.subject = null;
    for (const s of this.leaving) s.dispose();
    this.leaving = [];
    this.camera.clearViewOffset(); this.viewKey = '';
    for (const a of AMBS) audio.ambience(a, 0);
    this.restoreLook();
  }

  private saveLook() {
    const s = this.saved;
    s.fog.copy(ENV.uFogCol.value); s.key.copy(ENV.uKeyCol.value); s.light = ENV.uLightning.value; s.mist = POSTU.uMist.value; s.shafts = POSTU.uShafts.value;
    POSTU.uMist.value = 0; POSTU.uShafts.value = 0;
  }
  private restoreLook() {
    const s = this.saved;
    ENV.uFogCol.value.copy(s.fog); ENV.uKeyCol.value.copy(s.key); ENV.uLightning.value = s.light; POSTU.uMist.value = s.mist; POSTU.uShafts.value = s.shafts;
  }
  /** grade + ambience of the current set */
  private applyTheme() {
    const th = THEMES[this.cat];
    engine.grading({ ...th.grade, lift: th.grade.lift ?? [0, 0, 0] });
    for (const a of AMBS) audio.ambience(a, th.amb.find((x) => x[0] === a)?.[1] ?? 0);
    if (this.blurbEl) this.blurbEl.textContent = CODEX_CATS.find((c) => c.id === this.cat)?.blurb ?? '';
  }

  // ------------------------------------------------------------------------------------------------ dom
  private known(id: string) { return this.all || codexKnown(id); }
  private firstOf(cat: CodexCat) {
    const es = CODEX.filter((e) => e.cat === cat);
    return (es.find((e) => this.known(e.id)) ?? es[0]).id;
  }

  private buildDom() {
    this.nav?.destroy(); this.listPanel?.destroy(); this.page?.destroy(); this.root?.remove();
    const root = (this.root = h('div', 'menu-root cx-root', ui.layer('mode')));
    this.inkLayer = h('div', 'cx-ink', root);
    // the diorama gap: drag to turn, wheel to zoom, click to inspect
    const st = (this.stageEl = h('div', 'cx-stage ui-block', root));
    st.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      st.setPointerCapture(e.pointerId); this.drag = { id: e.pointerId, x: e.clientX, t: performance.now() };
      st.classList.add('grab');
    });
    st.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const dx = e.clientX - this.drag.x; this.drag.x = e.clientX;
      this.yawV = dx * 0.6; this.yaw += dx * 0.0085; this.idleT = 0;
    });
    const up = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const click = performance.now() - this.drag.t < 220 && Math.abs(this.yawV) < 2;
      this.drag = null; st.classList.remove('grab');
      if (click) this.inspect();
    };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
    st.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomGoal = clamp(this.zoomGoal * (e.deltaY > 0 ? 1.1 : 0.9), 0.55, 1.4); }, { passive: false });

    const head = h('div', 'cx-head', root);
    h('div', 'cx-title', head, 'The Codex');
    this.blurbEl = h('div', 'cx-blurb', head, '');
    this.countEl = h('div', 'cx-count', root, '');
    const tw = h('div', 'cx-tabs', root);
    this.tabsC = tabs(CODEX_CATS.map((c) => ({ id: c.id, label: c.name })), (id) => { void this.onTab(id as CodexCat); }, { parent: tw, active: this.cat });

    const lw = h('div', 'cx-listwrap', root);
    lw.style.left = LIST_X + 'px'; lw.style.width = listW(ui.width) + 'px';
    this.listPanel = panel({ skin: 'dark', parent: lw, flow: 'static', nav: false, parallax: 1.5, title: 'Races' });
    this.listC = list([], {
      parent: this.listPanel.body, cls: 'cx-list',
      onFocus: (it) => { this.queued = it.id; this.queueT = 0.09; },
      onPick: (it) => { if (it.id === this.entry?.id) this.inspect(); else { this.queued = null; void this.show(it.id); } },
    });
    const pw = h('div', 'cx-pagewrap', root);
    pw.style.right = PAGE_R + 'px'; pw.style.width = pageW(ui.width) + 'px';
    this.page = panel({ skin: 'parch', parent: pw, flow: 'static', nav: false, parallax: 1.5, title: ' ' });
    this.pageBody = h('div', 'cx-page', this.page.body);

    const pr = h('div', 'cx-prompts', root);
    pr.append(
      glyph('confirm', { text: 'Inspect' }),
      glyph({ kind: 'mouse', label: 'LMB' }, { text: 'Drag to turn', cls: 'kbm-only' }),
      glyph({ kind: 'mouse', label: 'Wheel' }, { text: 'Zoom', cls: 'kbm-only' }),
      padGlyph('RS', 'xbox', { text: 'Turn / read', cls: 'pad-only' }),
      padGlyph('RT', 'xbox', { text: 'Zoom', cls: 'pad-only' }),
      glyph('cancel', { text: 'Close the Codex' }),
    );
    this.nav = new FocusNav(root, {
      autofocus: false,
      onBack: () => this.back(),
      onTab: (d) => this.tabsC?.next(d),
      onKey: (e) => {
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.zoomGoal = clamp(this.zoomGoal * 0.9, 0.55, 1.4); return true; }
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.zoomGoal = clamp(this.zoomGoal * 1.1, 0.55, 1.4); return true; }
        return false;
      },
    });
  }

  private fillList(cat: CodexCat, sel: string) {
    const es = CODEX.filter((e) => e.cat === cat);
    const items: ListItem[] = es.map((e) => {
      const k = this.known(e.id);
      return { id: e.id, label: k ? e.name : '? ? ?', sub: k ? (cat === 'races' ? undefined : e.title) : 'Unwritten', dim: !k, value: k && this.fresh.has(e.id) ? 'New' : undefined };
    });
    this.listC?.set(items); this.listC?.select(sel);
    const n = es.filter((e) => this.known(e.id)).length;
    this.listPanel?.setTitle(`${CODEX_CATS.find((c) => c.id === cat)?.name ?? cat}  ${n}/${es.length}`);
    const all = CODEX.filter((e) => this.known(e.id)).length;
    if (this.countEl) this.countEl.textContent = `Pages inked  ${all} / ${CODEX.length}`;
    requestAnimationFrame(() => { const r = this.listC?.row(sel); if (r && this.ready) r.focus({ preventScroll: false }); });
  }

  private renderPage(e: CodexEntry) {
    const b = this.pageBody, P = this.page; if (!b || !P) return;
    const k = this.known(e.id);
    P.setTitle(k ? e.name : '? ? ?');
    b.replaceChildren();
    h('div', 'cx-kind', b, k ? `${e.title}  ·  ${SINGULAR[e.cat]}` : `${SINGULAR[e.cat]}  ·  unwritten`);
    if (!k) {
      h('p', 'cx-locked', b, 'The ink has not taken this page yet. Only a shape, held in the dark.');
      h('p', 'cx-hint', b, LOCK_HINT[e.cat]);
    } else {
      const lore = h('div', 'cx-lore', b);
      for (const para of e.lore) h('p', para.startsWith('"') ? 'q' : '', lore, para);
      if (e.facts.length) {
        const f = h('div', 'cx-facts', b);
        for (const [l, v] of e.facts) { const r = h('div', 'cx-fact', f); h('span', 'l', r, l); h('span', 'v', r, v); }
      }
    }
    P.body.scrollTop = 0;
  }

  // ------------------------------------------------------------------------------------------------ flow
  private async onTab(id: CodexCat) {
    if (this.entering || !this.dio) return;
    if (id === this.cat && this.dio.theme === id) return;
    const token = ++this.catToken;
    this.cat = id;
    const first = this.firstOf(id);
    this.fillList(id, first);
    audio.sfx('page_turn', { vol: 0.6 });
    // ink spills from the tab you chose
    const btn = this.tabsC?.button(id); const r = btn?.getBoundingClientRect();
    const flood = inkFlood({ parent: this.inkLayer ?? undefined, seed: 7 + id.length * 13, origin: r ? { x: r.left + r.width / 2, y: r.top + r.height } : undefined });
    audio.sfx('ink_dark', { vol: 0.32, rate: 1.15 });
    await flood.cover(0.6);
    if (token !== this.catToken) { flood.destroy(); return; }
    this.subject?.dispose(); this.subject = null;
    for (const s of this.leaving) s.dispose();
    this.leaving = [];
    await this.dio.apply(id, 3);
    if (token !== this.catToken) { flood.destroy(); return; }
    this.applyTheme();
    await Promise.race([this.show(first, true), sec(2.5)]);
    this.snapCamera();
    if (token !== this.catToken) { flood.destroy(); return; }
    audio.sfx('ledger_book', { vol: 0.35 });
    await flood.reveal(0.8);
    flood.destroy();
  }

  /** bring an entry onto the plinth: the old one sinks into the ink, the new one rises out of it */
  private async show(id: string, instant = false) {
    const e = CODEX_BY_ID[id]; const dio = this.dio;
    if (!e || !dio) return;
    if (this.entry?.id === id && this.subject) return;
    const token = ++this.showToken;
    this.entry = e;
    this.listC?.select(id);
    this.renderPage(e);
    if (!instant) audio.sfx('paper_rustle', { vol: 0.3, rate: 1.1 });
    const locked = !this.known(e.id);
    if (this.subject) { this.subject.sink = 0.0001; this.leaving.push(this.subject); this.subject = null; }
    dio.ink = 1;
    const sub = await this.buildSubject(e, locked);
    if (token !== this.showToken || !this.root) { sub?.dispose(); return; }
    if (!sub) return;
    this.frame(sub);
    sub.rise = instant ? 1 : 0.0001;
    dio.pivot.add(sub.root);
    this.subject = sub;
    this.yaw = 0; this.yawV = 0; this.zoomGoal = 1; this.idleT = 0;
    dio.ink = locked ? 1 : 0;
    if (!instant && !locked) audio.sfx('ink_dark', { vol: 0.12, rate: 1.5 });
  }

  private async buildSubject(e: CodexEntry, locked: boolean): Promise<Subject | null> {
    const s = e.show;
    const root = new THREE.Group(); root.name = 'codex:' + e.id;
    let char: Character | null = null, crea: Creature | null = null, hh = 1, rr = 0.5, baseYaw = -0.42;
    const own: THREE.Material[] = [];
    let ready: Promise<unknown> = Promise.resolve();
    try {
      if (s.kind === 'char') {
        char = buildCharacter(s.look, { personality: s.personality ?? '', detail: 2, shadows: true, seed: e.id.length });
        root.add(char.root); hh = char.height; rr = Math.max(0.35, char.radius); ready = char.ready;
        char.play(s.anim ?? 'idle');
      } else if (s.kind === 'creature') {
        crea = buildCreature(s.id, { shadows: true });
        root.add(crea.root); ready = crea.ready; hh = crea.height; rr = crea.radius; baseYaw = -0.62;
      } else if (s.kind === 'model' && isModel(s.name)) {
        await loadModel(s.name).catch(() => null);
        const m = model(s.name, { h: s.h, shadows: true });
        const sz = m.userData.size as THREE.Vector3;
        hh = s.h; rr = Math.max(sz.x, sz.z) / 2; baseYaw = -0.5;
        if (s.tint || s.metal != null) m.traverse((o) => {
          const me = o as THREE.Mesh; if (!me.isMesh) return;
          const c = (me.material as THREE.MeshStandardMaterial).clone();
          if (s.tint) c.color.set(s.tint);
          if (s.metal != null) { c.metalness = s.metal; c.roughness = Math.max(c.roughness, 0.5); } // matte: worn, never polished
          me.material = c; own.push(c);
        });
        // the long ones lie across the plinth
        if (sz.x > sz.y * 1.6 || sz.z > sz.y * 1.6) baseYaw = 0.6;
        root.add(m);
      } else if (s.kind === 'ledger') {
        hh = 0; rr = 0;
      }
    } catch (err) { console.warn('[codex] subject', e.id, err); }
    await Promise.race([ready, sec(4)]);
    if (locked) { inkify(root); setTimeout(() => inkify(root), 400); } // late parts (weapons, race kits) too
    const sub: Subject = {
      entry: e, root, locked, char, crea, h: hh, r: rr, rise: 1, sink: 0, baseYaw,
      dispose: () => { root.removeFromParent(); char?.dispose(); crea?.dispose(); for (const m of own) m.dispose(); },
    };
    return sub;
  }

  /** plinth size + camera framing for a subject */
  private frame(sub: Subject) {
    const dio = this.dio!;
    this.layoutView();
    if (sub.entry.show.kind === 'ledger') {
      dio.setPlinth('none', 0.6);
      this.orbitCam = true;
      const seat = dio.seat(this._seat);
      if (seat) { this.camTGoal.set(seat.x, seat.y + 0.8, seat.z); this.camDGoal = 9; }
      else {
        this.camTGoal.set(0, 3, -20); this.camDGoal = 14;
        // the set is still loading (slow machines): frame him the moment he is there
        void dio.whenLedger().then((l) => { if (l && this.subject === sub && this.dio === dio) this.frame(sub); });
      }
      dio.ledger?.play('gaze_down', { fade: 0.8 });
      return;
    }
    this.orbitCam = false;
    if (dio.ledger && dio.theme === 'legends') dio.ledger.play('write', { fade: 1 });
    const col = THEMES[dio.theme ?? 'races'].plinth.kind === 'column';
    dio.setPlinth(col ? 'column' : 'drum', col ? clamp(sub.r * 1.25 + 0.06, 0.22, 0.55) : clamp(sub.r * 1.55 + 0.12, 0.6, 1.7));
    const top = dio.topY, H = Math.max(sub.h, sub.r * 1.2, 0.2);
    this.camTGoal.set(0, top + H * 0.5 - (col ? 0.02 : 0.08), 0);
    // far enough for the height, and for the width to sit inside the gap between the panels
    const aspect = innerWidth / innerHeight;
    this.camDGoal = Math.max((H * 0.5 + (col ? 0.16 : 0.42)) / TAN * 1.18, (sub.r * 1.35 + 0.2) / (TAN * aspect * this.gapFrac * 0.9));
  }
  private snapCamera() { this.camT.copy(this.camTGoal); this.camD = this.camDGoal; this.zoom = this.zoomGoal; }

  /** a little life on demand: emotes, a happy creature; locked pages just shiver */
  private inspect() {
    const s = this.subject; if (!s || !this.ready) return;
    if (s.locked) { ui.sfx('error', 0.5); this.yawV += 6; this.pageBody?.querySelector('.cx-hint')?.classList.remove('warn'); requestAnimationFrame(() => this.pageBody?.querySelector('.cx-hint')?.classList.add('warn')); return; }
    if (s.char) {
      const pers = s.entry.show.kind === 'char' ? s.entry.show.personality ?? '' : '';
      s.char.play(EMOTE[pers] ?? 'wave');
      audio.sfx('cloth', { vol: 0.35 });
    } else if (s.crea) { s.crea.play('happy'); s.crea.setExpression('happy', 1.4); }
    else if (s.entry.show.kind === 'ledger') { this.dio?.ledger?.play('tear_page', { fade: 0.4 }); audio.sfx('king_whisper', { vol: 0.5 }); }
    else { this.yawV += 9; audio.sfx('wood_creak', { vol: 0.25, rate: 1.3 }); }
  }

  private back() {
    if (!this.ready) return;
    this.ready = false;
    ui.sfx('back', 0.6);
    void modes.go('menu', { from: 'codex' }, { transition: 'ink' });
  }

  // ------------------------------------------------------------------------------------------------ frame
  update(dt: number, realDt: number) {
    if (!this.ready || !this.dio) return;
    const d = realDt; this.t += d;
    // debounced focus browsing (holding a direction walks the list without building every model on the way)
    if (this.queued) { this.queueT -= d; if (this.queueT <= 0) { const id = this.queued; this.queued = null; void this.show(id); } }
    // turntable: drag / right stick, a slow sway when left alone
    const look = input.axis2('look');
    if (Math.abs(look.x) > 0.15) { this.yaw += look.x * d * 2.2; this.idleT = 0; }
    if (Math.abs(look.y) > 0.25 && this.page) this.page.body.scrollTop += look.y * d * 520;
    if (input.down('cardFocus')) this.zoomGoal = clamp(this.zoomGoal - d * 0.8, 0.55, 1.4);
    if (input.down('wheel')) this.zoomGoal = clamp(this.zoomGoal + d * 0.8, 0.55, 1.4);
    if (!this.drag) { this.yaw += this.yawV * d * 0.012; this.yawV = damp(this.yawV, 0, 2.6, d); }
    this.idleT += d;
    const sway = Math.sin(this.t * 0.35) * 0.32 * clamp((this.idleT - 2) / 3, 0, 1);
    const s = this.subject;
    if (s) {
      if (s.rise < 1) s.rise = Math.min(1, s.rise + d * 2.6);
      const k = easeOutBack(s.rise);
      s.root.scale.set(0.6 + 0.4 * k, k, 0.6 + 0.4 * k);
      s.root.rotation.y = s.baseYaw + this.yaw + sway;
      s.char?.update(d, {});
      s.crea?.update(d, {});
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const o = this.leaving[i];
      o.sink = Math.min(1, o.sink + d * 4.5);
      const q = 1 - o.sink * o.sink;
      o.root.scale.set(0.6 + 0.4 * q, Math.max(0.001, q), 0.6 + 0.4 * q);
      if (o.sink >= 1) { o.dispose(); this.leaving.splice(i, 1); }
    }
    // camera: ease to the framing, breathe, a touch of mouse parallax
    this.camT.lerp(this.camTGoal, 1 - Math.exp(-d * 4));
    this.camD = damp(this.camD, this.camDGoal, 4, d); this.zoom = damp(this.zoom, this.zoomGoal, 6, d);
    const m = input.mouse;
    this.par.x = damp(this.par.x, clamp(m.ndcX, -1, 1), 1.5, d); this.par.y = damp(this.par.y, clamp(m.ndcY, -1, 1), 1.5, d);
    if (this.orbitCam) this.camAz = damp(this.camAz, clamp(this.yaw * 0.35, -0.5, 0.5), 3, d); else this.camAz = damp(this.camAz, 0, 3, d);
    const dist = this.camD * this.zoom, el = 0.1 + this.par.y * 0.03 + Math.sin(this.t * 0.23) * 0.008;
    const az = this.camAz + this.par.x * 0.05 + Math.sin(this.t * 0.17) * 0.012;
    this.camera.position.set(this.camT.x + Math.sin(az) * Math.cos(el) * dist, this.camT.y + Math.sin(el) * dist, this.camT.z + Math.cos(az) * Math.cos(el) * dist);
    this.camera.lookAt(this.camT);
    this.layoutView();
    this.dio.update(d, this.camera);
    audio.listener(this.camera.position, this.camera);
  }

  /** shift the projection so the plinth sits in the gap between the two panels */
  private layoutView() {
    const W = innerWidth, H = innerHeight, z = ui.zoom || 1;
    const key = W + 'x' + H + '@' + z;
    if (key === this.viewKey) return;
    this.viewKey = key;
    const uw = W / z, gapL = LIST_X + listW(uw), gapR = uw - PAGE_R - pageW(uw);
    this.gapFrac = Math.max(0.15, (gapR - gapL) / uw);
    const lw = this.root?.querySelector<HTMLElement>('.cx-listwrap'), pw = this.root?.querySelector<HTMLElement>('.cx-pagewrap');
    if (lw) lw.style.width = listW(uw) + 'px'; if (pw) pw.style.width = pageW(uw) + 'px';
    const cx = (gapL + gapR) / 2, off = (uw / 2 - cx) * z;
    this.camera.aspect = W / H;
    this.camera.setViewOffset(W, H, off, -H * 0.03, W, H);
    this.camera.updateProjectionMatrix();
    if (this.stageEl) { this.stageEl.style.left = gapL + 24 + 'px'; this.stageEl.style.width = Math.max(120, gapR - gapL - 48) + 'px'; }
  }
}

function easeOutBack(x: number) { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

export default () => new CodexMode();
