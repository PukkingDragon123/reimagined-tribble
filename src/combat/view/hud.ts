// Battle HUD (physical UI kit look): captain plate (porthole portrait + HP / stamina / energy tubes + retreat ring),
// crew column (portrait tokens with HP arcs, order stamps, selection, KO), fallback card slots (1-4 / D-pad, brass
// frames, cooldown sweeps; hidden when the 3D card hand from src/cards takes over), boss / target bars, encounter
// plate + wave counter, callouts (skill names, "Parry!"), tutorial prompts with live glyphs, over-head HP bars,
// win / lose banners with the haul.
import * as THREE from 'three';
import './hud.css';
import { engine } from '../../core/engine';
import { input, type Action, type Glyph } from '../../core/input';
import { ui, h, icon, glyph, bar, crewToken, cooldownOverlay, type Bar, type CrewToken } from '../../ui';
import { portrait } from '../../chars/portrait';
import { buildCreature } from '../../chars/creatures';
import { SKILLS } from '../../data/skills';
import { fx } from '../../gfx/fx';
import type { Sim } from '../sim/sim';
import type { Unit, Outcome } from '../sim/types';
import type { CardHand } from '../cards';
import type { BattleCamera } from './camera';
import type { Presenter } from './presenter';
import type { PlayerControl } from './player';
import { ORDER_ICON } from './player';

const TYPE_ICON: Record<string, string> = { sword: 'sword', gun: 'pistols', fist: 'fist', animal: 'paw', ship: 'anchor', fire: 'fire', water: 'waves', support: 'heart' };
const STATUS_ICON: Record<string, string> = { burn: 'burn', bleed: 'bleed', stun: 'stun', soak: 'water', blind: 'eye', rally: 'morale', fear: 'skull', slow: 'hourglass', armorBreak: 'injury', guard: 'shield', taunt: 'bell', daze: 'stun', enrage: 'fire' };
const _s = { x: 0, y: 0, on: false }, _p = new THREE.Vector3();

// ------------------------------------------------------------------ portraits
const creatureShots = new Map<string, Promise<HTMLCanvasElement | null>>();
/** a studio still of a creature's head (Dumpling and friends) */
export function creaturePortrait(id: string): Promise<HTMLCanvasElement | null> {
  let p = creatureShots.get(id);
  if (!p) {
    p = (async () => {
      try {
        const c = buildCreature(id, { shadows: false }); await c.ready;
        const sc = new THREE.Scene(); sc.add(c.root);
        sc.add(new THREE.HemisphereLight(0xfff2dc, 0x2a2018, 1.6));
        const key = new THREE.DirectionalLight(0xfff0d8, 3.2); key.position.set(2, 3, 4); sc.add(key);
        const rim = new THREE.DirectionalLight(0x9cc8ff, 1.6); rim.position.set(-3, 2, -3); sc.add(rim);
        c.update(0.016, {}); c.root.rotation.y = 0.55; c.root.updateMatrixWorld(true);
        const top = c.headTop(new THREE.Vector3()); const hh = Math.max(0.4, c.height);
        const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50); const look = new THREE.Vector3(0, top.y - hh * 0.32, 0);
        cam.position.set(look.x + hh * 0.35, look.y + hh * 0.12, look.z + hh * 2.1); cam.lookAt(look);
        const cv = engine.snapshot(sc, cam, 192, 192, true); c.dispose(); return cv;
      } catch (e) { console.warn('[combat] creature portrait', id, e); return null; }
    })();
    creatureShots.set(id, p);
  }
  return p;
}
function unitPortrait(u: Unit, tok: CrewToken) {
  if (u.look) { try { tok.setPortrait(portrait(u.look, { pose: 'head', size: 160, bg: null })); } catch (e) { console.warn(e); } }
  else if (u.creature) creaturePortrait(u.creature).then((c) => { if (c) tok.setPortrait(c); });
}

interface CrewRow { u: Unit; tok: CrewToken; el: HTMLElement; order: HTMLElement; hp: number; ko: boolean; ord: string; st: string }
interface Slot { id: string; el: HTMLElement; cd: ReturnType<typeof cooldownOverlay>; cost: HTMLElement; why: string }
interface HpTag { el: HTMLElement; fill: HTMLElement; u: Unit | null }

export class BattleHud {
  root: HTMLElement;
  /** set false when the 3D card hand (src/cards) draws the cards */
  private _showCards = true; private slowT = 0; private lastRk = -1; private targetOn = false;
  private capTok: CrewToken | null = null; private hpBar: Bar | null = null; private stBar: Bar | null = null; private enBar: Bar | null = null;
  private capHp = -1; private capSt = -1; private capEn = -1;
  private crew: CrewRow[] = [];
  private slots: Slot[] = [];
  private cardsEl: HTMLElement; private crewEl: HTMLElement; private calloutEl: HTMLElement; private tutEl: HTMLElement; private bannerEl: HTMLElement;
  private bossEl: HTMLElement; private bossBar: Bar | null = null; private boss: Unit | null = null; private bossName: HTMLElement;
  private targetEl: HTMLElement; private targetBar: Bar; private targetName: HTMLElement; private target: Unit | null = null;
  private waveEl: HTMLElement; private retreatEl: HTMLElement; private hintEl: HTMLElement;
  private tags: HpTag[] = []; private tagsEl: HTMLElement;
  private offCards: () => void;
  private t = 0;

  constructor(private sim: Sim, private cards: CardHand, private cam: BattleCamera, private pres: Presenter, private player: PlayerControl) {
    const R = (this.root = h('div', 'cb-hud', ui.layer('hud')));
    this.tagsEl = h('div', 'cb-tags', R);
    // ---- top: encounter plate + wave, boss bar, target
    const top = h('div', 'cb-top', R);
    const plate = h('div', 'cb-plate', top); h('span', 'cb-plate-name', plate, sim.def.name); this.waveEl = h('span', 'cb-plate-sub', plate, '');
    this.bossEl = h('div', 'cb-boss', top); this.bossName = h('div', 'cb-boss-name', this.bossEl, '');
    this.targetEl = h('div', 'cb-target', top); this.targetName = h('div', 'cb-target-name', this.targetEl, ''); this.targetBar = bar('enemy', { width: 240, size: 'sm', parent: this.targetEl });
    this.calloutEl = h('div', 'cb-callouts', R);
    this.tutEl = h('div', 'cb-tut', R);
    this.bannerEl = h('div', 'cb-banner', R);
    // ---- captain plate (bottom left)
    const cap = sim.captain;
    const cp = h('div', 'cb-cap', R);
    if (cap) {
      const left = h('div', 'cb-cap-por', cp);
      this.capTok = crewToken({ name: cap.name, hp: cap.hp, maxHp: cap.maxHp, showName: false, parent: left });
      unitPortrait(cap, this.capTok);
      const bars = h('div', 'cb-cap-bars', cp);
      h('div', 'cb-cap-name', bars, cap.title ? `${cap.name}` : cap.name);
      this.hpBar = bar('hp', { value: cap.hp, max: cap.maxHp, width: 280, parent: bars });
      this.stBar = bar('stamina', { value: cap.stamina, max: cap.maxStamina, width: 230, size: 'sm', parent: bars });
      this.enBar = bar('energy', { value: cap.energy, max: cap.maxEnergy, width: 280, segments: 10, parent: bars });
      this.retreatEl = h('div', 'cb-retreat', cp); this.retreatEl.appendChild(glyph('retreat', { text: 'Hold: retreat' }));
    } else this.retreatEl = h('div', 'cb-retreat', cp);
    // ---- crew column (left)
    this.crewEl = h('div', 'cb-crew', R);
    const head = h('div', 'cb-crew-head', this.crewEl);
    head.append(glyph('cyclePrev'), glyph('cycleNext'), h('span', 'cb-crew-lbl', null, 'crew'), glyph('selectAll', { text: 'all' }));
    for (const u of sim.units) if (u.team === 0 && u !== cap && (u.kind === 'crew' || u.kind === 'companion')) this.addCrew(u);
    // ---- cards (bottom centre)
    this.cardsEl = h('div', 'cb-cards', R);
    this.buildSlots();
    this.offCards = cards.onChange(() => this.refreshSlots());
    // ---- hints (bottom right)
    this.hintEl = h('div', 'cb-hints', R);
    const hints: [Action, string][] = [['dodge', 'Dodge'], ['block', 'Block'], ['interact', 'Lift / throw'], ['wheel', 'Orders'], ['companion', 'Big Belch'], ['tactical', 'Tactical']];
    for (const [a, t] of hints) this.hintEl.appendChild(glyph(a, { text: t }));
    setTimeout(() => this.hintEl.classList.add('dim'), 14000);
    pres.onCallout = (text, u, kind) => this.callout(text, kind, u);
  }

  get showCards() { return this._showCards; }
  set showCards(v: boolean) { this._showCards = v; this.cardsEl.style.display = v ? '' : 'none'; this.player.cardsExternal = !v; }

  private addCrew(u: Unit) {
    const i = this.crew.length;
    const el = h('div', 'cb-mate', this.crewEl);
    const tok = crewToken({ name: u.name, hp: u.hp, maxHp: u.maxHp, parent: el });
    tok.el.addEventListener('click', () => { this.player.selected = this.player.selected === u ? null : u; });
    tok.el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.player.selected = u; });
    unitPortrait(u, tok);
    const order = h('span', 'cb-order', el);
    this.crew.push({ u, tok, el, order, hp: u.hp, ko: false, ord: '', st: '' });
    void i;
  }

  private buildSlots() {
    this.cardsEl.replaceChildren(); this.slots = [];
    const hand = this.cards.hand.slice(0, 4);
    hand.forEach((id, i) => {
      const S = SKILLS[id]; const who = this.cards.unitFor(id);
      const el = h('button', 'cb-card ui-block', this.cardsEl); (el as HTMLButtonElement).type = 'button';
      const face = h('span', 'cb-card-face', el);
      face.appendChild(icon(TYPE_ICON[S.type] ?? 'star', 48));
      h('span', 'cb-card-name', el, S.name);
      h('span', 'cb-card-who', el, who && who !== this.sim.captain ? who.name : '');
      const cost = h('span', 'cb-card-cost', el, String(S.energy));
      el.appendChild(glyph(('card' + (i + 1)) as Action, { cls: 'cb-card-key' }));
      const cd = cooldownOverlay(face);
      el.addEventListener('click', () => this.player.playCard(i));
      el.addEventListener('mouseenter', () => { el.classList.add('hot'); });
      el.addEventListener('mouseleave', () => { el.classList.remove('hot'); });
      el.title = `${S.name} (${S.energy} energy) - ${S.desc}`;
      this.slots.push({ id, el, cd, cost, why: '' });
    });
    this.refreshSlots();
  }
  private refreshSlots() {
    for (const s of this.slots) {
      const why = this.cards.why(s.id); const cd = this.cards.cooldown(s.id), mx = this.cards.cooldownMax(s.id);
      s.cd.set(mx > 0 ? cd / mx : 0, cd);
      if (why !== s.why) { s.el.classList.toggle('poor', why === 'energy'); s.el.classList.toggle('off', why === 'unit' || why === 'locked'); s.el.classList.toggle('ready', why === ''); s.why = why; }
    }
  }

  // ---------------------------------------------------------------- transient bits
  callout(text: string, kind: 'card' | 'foe' | 'wave' | 'info', u?: Unit | null) {
    const el = h('div', 'cb-callout ' + kind, this.calloutEl);
    if (kind === 'card' && u) h('span', 'cb-callout-who', el, u.name);
    h('span', 'cb-callout-text', el, text);
    while (this.calloutEl.children.length > 3) this.calloutEl.firstElementChild!.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, kind === 'wave' ? 2600 : kind === 'info' ? 1000 : 1500);
  }
  /** tutorial / director prompt: text with live glyphs; null clears */
  tutorial(text: string | null, actions: (Action | Glyph)[] = []) {
    this.tutEl.replaceChildren(); this.tutEl.classList.toggle('on', !!text);
    if (!text) return;
    const card = h('div', 'cb-tut-card', this.tutEl);
    for (const a of actions) card.appendChild(glyph(a, { size: 'l' }));
    h('span', 'cb-tut-text', card, text);
  }
  /** victory / defeat / escape banner with the haul; resolves when the player continues */
  banner(outcome: Outcome, loot: { gold: number; bounty: number; xp: number }, sub = ''): Promise<void> {
    const B = this.bannerEl; B.replaceChildren(); B.className = 'cb-banner on ' + outcome;
    // the board owns the screen: no stray damage numbers / health tags over it
    fx.numbers.clear(); document.body.classList.add('cb-banner-on');
    const board = h('div', 'cb-banner-board ui-block', B);
    h('div', 'cb-banner-title', board, outcome === 'win' ? 'Victory' : outcome === 'lose' ? 'Defeated' : 'Escaped');
    h('div', 'cb-banner-sub', board, sub || (outcome === 'win' ? 'The deck is yours.' : outcome === 'lose' ? 'The Ledger King turns the page...' : 'Live to fight another tide.'));
    if (outcome === 'win') {
      const haul = h('div', 'cb-haul', board);
      const it = (ic: string, v: string) => { const e = h('span', 'cb-haul-it', haul); e.appendChild(icon(ic, 48)); h('span', 'cb-haul-num', e, v); };
      if (loot.gold) it('gold', `+${loot.gold} G`); if (loot.bounty) it('bounty', `+${loot.bounty} G bounty`); if (loot.xp) it('xp', `+${loot.xp} xp`);
    }
    const cont = h('div', 'cb-banner-cont', board); cont.appendChild(glyph('confirm', { text: 'Continue' }));
    return new Promise((res) => {
      const t0 = performance.now();
      const off = ui.onTick(() => {
        if (performance.now() - t0 < 1200) return;
        if (input.pressed('confirm') || input.pressed('attack') || input.mouse.pressed[0]) { off(); B.classList.add('out'); setTimeout(() => res(), 350); }
      });
    });
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, realDt: number) {
    this.t += realDt; const sim = this.sim; const cap = sim.captain;
    // captain
    if (cap && this.hpBar) {
      if (Math.abs(cap.hp - this.capHp) >= 0.5) { this.capHp = cap.hp; this.hpBar.set(cap.hp, cap.maxHp); this.capTok?.setHp(cap.hp, cap.maxHp); this.capTok?.setDown(!cap.alive); }
      if (Math.abs(cap.stamina - this.capSt) >= 1) { this.capSt = cap.stamina; this.stBar!.set(cap.stamina, cap.maxStamina); }
      if (Math.abs(cap.energy - this.capEn) >= 0.5) { this.capEn = cap.energy; this.enBar!.set(cap.energy, cap.maxEnergy); }
    }
    const rk = this.player.retreatK;
    if (Math.abs(rk - this.lastRk) > 0.004 || (rk === 0) !== (this.lastRk === 0)) { this.lastRk = rk; this.retreatEl.classList.toggle('on', rk > 0.02); this.retreatEl.style.setProperty('--k', rk.toFixed(3)); }
    // text / status / boss lookups at 5 Hz (strings + DOM text are not per-frame work)
    this.slowT -= realDt; const slow = this.slowT <= 0; if (slow) { this.slowT = 0.2; this.retreatEl.classList.toggle('blocked', !sim.def.canRetreat); }
    // crew
    for (const c of this.crew) {
      const u = c.u;
      if (Math.abs(u.hp - c.hp) >= 0.5) { c.hp = u.hp; c.tok.setHp(u.hp, u.maxHp); }
      const ko = !u.alive; if (ko !== c.ko) { c.ko = ko; c.tok.setDown(ko); c.el.classList.toggle('ko', ko); }
      c.tok.setSelected(this.player.selected === u);
      const ord = u.alive && u.order.kind !== 'none' ? u.order.kind : '';
      if (ord !== c.ord) { c.ord = ord; c.order.replaceChildren(); if (ord && ORDER_ICON[ord]) c.order.appendChild(icon(ORDER_ICON[ord], 24, { finish: 'brass' })); c.order.classList.toggle('on', !!ord); c.order.classList.remove('stamp'); void c.order.offsetWidth; c.order.classList.add('stamp'); }
      if (slow) {
        let st = ''; for (const k in u.status) if (u.status[k as keyof typeof u.status] > 0 && STATUS_ICON[k]) st += k + ',';
        if (st !== c.st) { c.st = st; c.tok.setStatus(st.split(',').filter(Boolean).map((k) => STATUS_ICON[k])); }
      }
    }
    // wave / timer
    if (slow) this.slowUpdate();
    if (this.boss && this.bossBar && Math.abs(this.bossBar.value - Math.max(this.boss.hp, 0)) >= 0.5) this.bossBar.set(Math.max(0, this.boss.hp), this.boss.maxHp);
    // target frame (hovered or attacked foe, not the boss)
    const tg = (this.player.hover && this.player.hover.team === 1 ? this.player.hover : cap?.intent.target) ?? null;
    const showT = !!tg && tg.alive && tg !== this.boss;
    if (tg !== this.target) { this.target = tg; if (tg) { this.targetName.textContent = tg.title ? `${tg.name} - ${tg.title}` : tg.name; this.targetBar.set(tg.hp, tg.maxHp, true); } }
    if (showT && tg) this.targetBar.set(Math.max(0, tg.hp), tg.maxHp);
    if (showT !== this.targetOn) { this.targetOn = showT; this.targetEl.classList.toggle('on', showT); }
    this.updateTags();
  }

  private slowUpdate() {
    const sim = this.sim;
    const W = sim.def.waves?.length ?? 0; const win = sim.def.win ?? 'eliminate';
    let sub = '';
    if (win.startsWith('survive:')) { const left = Math.max(0, +win.slice(8) - sim.t); sub = `Hold out ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`; }
    else if (W) sub = `Wave ${Math.min(W + 1, sim.waveIdx + 1)} / ${W + 1}`;
    else { let n = 0; for (const u of sim.units) if (u.alive && u.team === 1) n++; sub = n ? `${n} foe${n > 1 ? 's' : ''} standing` : ''; }
    if (this.waveEl.textContent !== sub) this.waveEl.textContent = sub;
    // boss bar: the first standing boss
    if (!this.boss || this.boss.out) {
      let b: Unit | null = null; for (const u of sim.units) if (u.team === 1 && u.boss && !u.out) { b = u; break; }
      if (b !== this.boss) {
        this.boss = b; this.bossEl.classList.toggle('on', !!b);
        if (b) { this.bossName.textContent = b.title ? `${b.name}, ${b.title}` : b.name; this.bossBar?.el.remove(); this.bossBar = bar('enemy', { value: b.hp, max: b.maxHp, width: 560, segments: 20, parent: this.bossEl }); }
      }
    }
  }

  /** small HP bars over heads: foes that were hit lately or are hovered, hurt crew */
  private updateTags() {
    const W = innerWidth, H = innerHeight; const sim = this.sim; let n = 0;
    for (const u of sim.units) {
      if (!u.alive || u.out || u === sim.captain || u.boss) continue;
      const hurt = u.hp < u.maxHp - 0.5; const hot = u === this.player.hover || u === sim.captain?.intent.target;
      if (!hurt && !hot) continue;
      const b = this.pres.bodies.get(u.id); if (!b) continue;
      _p.copy(b.head); _p.y += 0.32; this.cam.toScreen(_p, W, H, _s); if (!_s.on) continue;
      let T = this.tags[n]; if (!T) { const el = h('div', 'cb-tag', this.tagsEl); const fill = h('span', 'cb-tag-fill', el); T = { el, fill, u: null }; this.tags.push(T); }
      if (T.u !== u) { T.u = u; T.el.className = 'cb-tag ' + (u.team === 0 ? 'ally' : 'foe'); }
      T.el.style.transform = `translate(${_s.x.toFixed(1)}px, ${_s.y.toFixed(1)}px)`; T.el.style.display = '';
      T.fill.style.width = ((Math.max(0, u.hp) / u.maxHp) * 100).toFixed(1) + '%';
      T.el.classList.toggle('hot', hot);
      n++;
    }
    for (let i = n; i < this.tags.length; i++) if (this.tags[i].el.style.display !== 'none') { this.tags[i].el.style.display = 'none'; this.tags[i].u = null; }
  }

  hide(on: boolean) { this.root.classList.toggle('hidden', on); }
  dispose() { this.offCards(); this.root.remove(); document.body.classList.remove('cb-banner-on'); }
}
