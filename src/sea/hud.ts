// Sailing HUD (physical): gold / bounty / day chips + crew morale, a leather compass tape with brass lubber mark and
// bearings to islands / hostiles / the chart waypoint, the helm cluster on walnut (live brass compass needle inside a
// wind ring that shows the no-go cone and the best reach, knots, sail setting, hull + canvas tubes), the gun plates
// (port / starboard reload sweeps, the armed side lit), context prompts with a hold ring, status slips and the
// spyglass (brass eyepiece, ship identification tag).
import { h, ui, icon, glyph, padGlyph, bar, hudResources, compassDial, cooldownOverlay, type Bar } from '../ui';
import { SEA } from '../data/sea';
import { G } from '../core/state';
import type { Action } from '../core/input';
import './sea.css';

export interface TapeMark { key: string; bearing: number; dist: number; kind: 'island' | 'hostile' | 'ship' | 'waypoint' | 'fleet' | 'loot'; label: string }
export interface HudState {
  /** ship bearing (rad, clockwise from north) */
  bearing: number;
  knots: number;
  sail: number; notch: number;
  /** where the wind comes FROM relative to the bow (rad, + = to port... clockwise on the gauge) */
  windRel: number; windMs: number; noGo: number; drive: number; luff: number;
  hull: number; maxHull: number; sailsDmg: number;
  reload: { port: number; star: number; max: number };
  balls: { port: number; star: number };
  armed: 1 | -1 | 0;
  grounded: boolean; irons: boolean; anchored: boolean; struck: boolean;
  marks: TapeMark[];
  morale: number;
}
export interface SpyInfo { name: string; title: string; faction: string; hp: number; dist: number; hostile: boolean; tagged: boolean; cargo?: string }

const deg = (r: number) => r * 180 / Math.PI;
const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class SeaHud {
  readonly root: HTMLElement;
  private tape: HTMLElement; private strip: HTMLElement; private marks = new Map<string, { el: HTMLElement; d: HTMLElement; seen: number }>();
  private helm: HTMLElement; private windCv: HTMLCanvasElement; private windG: CanvasRenderingContext2D;
  private dial: ReturnType<typeof compassDial> | null = null;
  private knotsEl: HTMLElement; private sailEl: HTMLElement; private sailPips: HTMLElement[] = []; private pointEl: HTMLElement;
  private hullBar: Bar; private sailBar: Bar;
  private guns: Record<'port' | 'star', { el: HTMLElement; cd: ReturnType<typeof cooldownOverlay>; n: HTMLElement }>;
  private promptEl: HTMLElement; private promptText: HTMLElement; private promptGlyph: HTMLElement | null = null; private promptAction = ''; private holdRing: HTMLElement;
  private status: HTMLElement;
  private spyEl: HTMLElement; private spyTag: HTMLElement; private spyName: HTMLElement; private spySub: HTMLElement; private spyHp: HTMLElement; private spyMark: HTMLElement;
  private moraleEl: HTMLElement;
  private chips: ReturnType<typeof hudResources>;
  private fleetEl: HTMLElement;
  private last: Record<string, string | number> = {};
  private windKey = '';
  private t = 0;

  constructor() {
    const root = (this.root = h('div', 'sea-hud', ui.layer('hud')));
    // ---- top-left: purse, bounty, day + morale
    this.chips = hudResources(root, ['gold', 'bounty', 'day']);
    const mo = h('div', 'sea-morale', root);
    mo.append(icon('morale', 30));
    h('span', 'sm-lab', mo, 'Morale');
    this.moraleEl = h('span', 'sm-num', mo, '--');
    // ---- top-centre: compass tape
    this.tape = h('div', 'sea-tape', root);
    const win = h('div', 'st-win', this.tape);
    this.strip = h('div', 'st-strip', win);
    for (let k = -1; k <= 1; k++) for (let i = 0; i < 8; i++) {
      const c = h('span', 'st-card' + (i % 2 ? ' minor' : ''), this.strip, CARD[i]);
      c.style.left = ((k * 8 + i) * 45 * 4) + 'px';
    }
    h('div', 'st-lubber', this.tape);
    h('div', 'st-cap l', this.tape); h('div', 'st-cap r', this.tape);
    // ---- bottom-left: helm cluster
    const helm = (this.helm = h('div', 'sea-helm', root));
    const gauge = h('div', 'sh-gauge', helm);
    this.windCv = h('canvas', 'sh-wind', gauge) as HTMLCanvasElement;
    this.windCv.width = this.windCv.height = 420;
    this.windG = this.windCv.getContext('2d')!;
    try { this.dial = compassDial({ parent: gauge, size: 150, label: 'Ship\'s compass' }); this.dial.el.classList.add('sh-dial'); }
    catch (e) { console.warn('[sea] compass', e); }
    const col = h('div', 'sh-col', helm);
    const sp = h('div', 'sh-speed', col);
    this.knotsEl = h('span', 'sh-kn', sp, '0'); h('span', 'sh-unit', sp, 'knots');
    const sails = h('div', 'sh-sails', col);
    for (let i = 0; i < 2; i++) { const p = h('span', 'sh-pip', sails); p.append(icon('sail', 30)); this.sailPips.push(p); }
    this.sailEl = h('span', 'sh-sailtxt', sails, 'Full sail');
    this.pointEl = h('div', 'sh-point', col, 'Beam reach');
    const bars = h('div', 'sh-bars', helm);
    this.hullBar = bar('hull', { value: 100, max: 100, width: 300, size: 'sm', parent: bars, text: false });
    this.sailBar = bar('energy', { value: 100, max: 100, width: 300, size: 'sm', parent: bars, icon: 'sail', text: false });
    // ---- bottom-right: the guns
    const gw = h('div', 'sea-guns', root);
    const mk = (cls: string, title: string) => {
      const el = h('div', 'sg-plate ' + cls, gw);
      const slot = h('div', 'sg-slot', el); slot.append(icon('cannon', 52));
      const cd = cooldownOverlay(slot);
      h('div', 'sg-name', el, title);
      const n = h('div', 'sg-n', el, 'x3');
      return { el, cd, n };
    };
    this.guns = { port: mk('port', 'Larboard'), star: mk('star', 'Starboard') };
    const fire = h('div', 'sg-fire', gw);
    fire.append(glyph({ kind: 'mouse', label: 'LMB' }, { cls: 'kbm-only' }), padGlyph('RT', 'xbox', { cls: 'pad-only' }));
    h('span', 'sg-fire-t', fire, 'Fire the broadside facing your view');
    // ---- fleet roster (right)
    this.fleetEl = h('div', 'sea-fleet', root);
    // ---- context prompt + hold ring
    this.promptEl = h('div', 'sea-prompt', root);
    this.holdRing = h('span', 'sp-ring', this.promptEl);
    this.promptText = h('span', 'sp-text', this.promptEl);
    // ---- status slip (aground / in irons / struck)
    this.status = h('div', 'sea-status', root);
    // ---- spyglass
    this.spyEl = h('div', 'sea-spy', root);
    h('div', 'ss-glass', this.spyEl); h('div', 'ss-ring', this.spyEl); h('div', 'ss-cross', this.spyEl);
    this.spyTag = h('div', 'ss-tag', this.spyEl);
    this.spyName = h('div', 'ss-name', this.spyTag); this.spySub = h('div', 'ss-sub', this.spyTag);
    this.spyHp = h('div', 'ss-hp', this.spyTag); h('i', '', this.spyHp);
    this.spyMark = h('div', 'ss-mark', this.spyTag);
    const hint = h('div', 'ss-hint', this.spyEl);
    hint.append(glyph('interact', { text: 'Mark target for the fleet' }));
  }

  show(on: boolean) { this.root.style.display = on ? '' : 'none'; }
  /** hide the helm / guns while a chart or a cinematic owns the screen */
  quiet(on: boolean) { this.root.classList.toggle('quiet', on); }

  private set(key: string, v: string | number, f: (v: string | number) => void) { if (this.last[key] !== v) { this.last[key] = v; f(v); } }

  update(dt: number, s: HudState) {
    this.t += dt;
    // ---- tape: 4 px per degree, bearing at the centre
    const px = -deg(s.bearing) * 4;
    this.strip.style.transform = `translate3d(${px.toFixed(1)}px,0,0)`;
    for (const m of this.marks.values()) m.seen = 0;
    for (const m of s.marks) {
      let e = this.marks.get(m.key);
      if (!e) {
        const el = h('div', 'st-mark ' + m.kind, this.strip);
        el.append(icon(m.kind === 'island' ? 'anchor' : m.kind === 'hostile' ? 'skull' : m.kind === 'waypoint' ? 'flag' : m.kind === 'loot' ? 'chest' : m.kind === 'fleet' ? 'ship' : 'eye', 26));
        const d = h('span', 'st-d', el);
        h('span', 'st-l', el, m.label);
        e = { el, d, seen: 0 }; this.marks.set(m.key, e);
      }
      e.seen = 1;
      // place it on the copy of the strip nearest the centre
      let b = deg(wrap(m.bearing)); const c = deg(wrap(s.bearing));
      if (b - c > 180) b -= 360; else if (c - b > 180) b += 360;
      e.el.style.left = (b * 4) + 'px';
      const dt2 = m.dist >= 1000 ? (m.dist / 1000).toFixed(1) + 'km' : Math.round(m.dist / 10) * 10 + 'm';
      if (e.d.textContent !== dt2) e.d.textContent = dt2;
    }
    for (const [k, m] of this.marks) if (!m.seen) { m.el.remove(); this.marks.delete(k); }
    // ---- helm
    this.set('kn', Math.round(s.knots), (v) => (this.knotsEl.textContent = String(v)));
    this.set('notch', s.notch, (v) => {
      this.sailEl.textContent = SEA.notchNames[v as number] ?? '';
      this.sailPips.forEach((p, i) => p.classList.toggle('on', (v as number) > i));
    });
    const point = s.anchored ? 'At anchor' : s.irons ? 'In irons' : s.windRel != null ? pointName(Math.abs(s.windRel), s.noGo) : '';
    this.set('point', point, (v) => { this.pointEl.textContent = String(v); this.pointEl.classList.toggle('bad', v === 'In irons'); });
    this.hullBar.set(Math.max(0, s.hull), s.maxHull);
    this.sailBar.set(Math.round((1 - s.sailsDmg) * 100), 100);
    this.helm.classList.toggle('low', s.hull / s.maxHull < 0.3);
    if (this.dial) this.dial.setHeading(wrap(-s.bearing));
    const wk = `${Math.round(deg(s.windRel) / 2)}|${Math.round(s.windMs)}|${Math.round(s.luff * 10)}`;
    if (wk !== this.windKey) { this.windKey = wk; this.drawWind(s); }
    // ---- guns
    const g = (side: 'port' | 'star', t: number, n: number, armed: boolean) => {
      const G2 = this.guns[side];
      G2.cd.set(t > 0 ? t / s.reload.max : 0, t > 0 ? t : undefined);
      this.set('arm' + side, armed ? 1 : 0, (v) => G2.el.classList.toggle('armed', v === 1));
      this.set('n' + side, n, (v) => (G2.n.textContent = 'x' + v));
    };
    g('port', s.reload.port, s.balls.port, s.armed === 1);
    g('star', s.reload.star, s.balls.star, s.armed === -1);
    // ---- status
    const st = s.struck ? '' : s.grounded ? 'Aground! Bear away to deep water' : s.irons ? 'In irons: turn off the wind' : '';
    this.set('status', st, (v) => { this.status.textContent = String(v); this.status.classList.toggle('on', !!v); });
    this.set('morale', Math.round(s.morale), (v) => (this.moraleEl.textContent = String(v)));
  }

  /** wind ring: brass arrow where the wind comes from, the no-go cone in red ink, the best reach in green */
  private drawWind(s: HudState) {
    const g = this.windG, W = 420, C = W / 2;
    g.clearRect(0, 0, W, W);
    const R0 = 150, R1 = 196;
    const a0 = s.windRel; // wind-from relative to the bow, clockwise on screen
    const ang = (a: number) => a - Math.PI / 2;
    // sectors: no-go (both sides of the wind), best reach (75..130 deg off), run
    const sector = (from: number, to: number, col: string) => { g.beginPath(); g.arc(C, C, R1 - 8, ang(from), ang(to)); g.arc(C, C, R0 + 6, ang(to), ang(from), true); g.closePath(); g.fillStyle = col; g.fill(); };
    sector(a0 - s.noGo, a0 + s.noGo, 'rgba(170,40,24,0.62)');
    for (const sd of [1, -1]) {
      sector(a0 + sd * (s.noGo + 0.35), a0 + sd * 1.95, 'rgba(70,150,60,0.42)');
      sector(a0 + sd * s.noGo, a0 + sd * (s.noGo + 0.35), 'rgba(200,160,50,0.38)');
    }
    // fine ticks
    g.strokeStyle = 'rgba(30,18,8,0.75)'; g.lineWidth = 2;
    for (let i = 0; i < 32; i++) { const a = ang((i / 32) * TAU); const r = i % 4 ? R1 - 16 : R1 - 26; g.beginPath(); g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r); g.lineTo(C + Math.cos(a) * (R1 - 6), C + Math.sin(a) * (R1 - 6)); g.stroke(); }
    // the bow mark
    g.fillStyle = '#f2d36c'; g.beginPath(); g.moveTo(C, C - R1 - 2); g.lineTo(C - 11, C - R1 + 18); g.lineTo(C + 11, C - R1 + 18); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(20,10,4,0.8)'; g.lineWidth = 2; g.stroke();
    // wind arrow pointing inward from where it blows
    const a = ang(a0), len = 34 + Math.min(24, s.windMs * 1.6);
    const ox = C + Math.cos(a) * (R1 + 4), oy = C + Math.sin(a) * (R1 + 4);
    const ix = C + Math.cos(a) * (R1 - len), iy = C + Math.sin(a) * (R1 - len);
    const grd = g.createLinearGradient(ox, oy, ix, iy); grd.addColorStop(0, '#fff2c0'); grd.addColorStop(1, '#c8962e');
    g.strokeStyle = 'rgba(10,6,2,0.85)'; g.lineWidth = 15; g.lineCap = 'round'; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ix, iy); g.stroke();
    g.strokeStyle = grd; g.lineWidth = 9; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ix, iy); g.stroke();
    const nx = Math.cos(a), ny = Math.sin(a), tx = -ny, ty = nx;
    g.fillStyle = '#e8c060'; g.strokeStyle = 'rgba(10,6,2,0.9)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(ix - nx * 16, iy - ny * 16); g.lineTo(ix + tx * 14 + nx * 4, iy + ty * 14 + ny * 4); g.lineTo(ix - tx * 14 + nx * 4, iy - ty * 14 + ny * 4); g.closePath(); g.fill(); g.stroke();
    // luff flutter marks
    if (s.luff > 0.3) { g.strokeStyle = 'rgba(190,40,20,0.9)'; g.lineWidth = 4; for (let i = -1; i <= 1; i++) { const b = ang(a0 + i * 0.12); g.beginPath(); g.arc(C, C, R0 - 6, b - 0.04, b + 0.04); g.stroke(); } }
  }

  /** context prompt (null hides); hold 0..1 draws the ring */
  prompt(p: { action: Action; text: string; hold?: number } | null) {
    if (!p) { this.set('prompt', '', () => this.promptEl.classList.remove('on')); return; }
    if (this.promptAction !== p.action) {
      this.promptAction = p.action;
      this.promptGlyph?.remove(); this.promptGlyph = glyph(p.action, { size: 'l' }); this.holdRing.after(this.promptGlyph);
    }
    this.set('prompt', p.text, (v) => { this.promptText.textContent = String(v); this.promptEl.classList.add('on'); });
    const hold = p.hold ?? 0;
    this.holdRing.style.setProperty('--p', (hold * 360).toFixed(0) + 'deg');
    this.holdRing.classList.toggle('on', hold > 0);
  }

  spy(k: number, info: SpyInfo | null) {
    this.spyEl.style.opacity = k.toFixed(3);
    this.spyEl.classList.toggle('on', k > 0.02);
    this.spyTag.classList.toggle('on', !!info && k > 0.8);
    if (info) {
      this.set('spyName', info.name, (v) => (this.spyName.textContent = String(v)));
      const sub = `${info.title}  ·  ${Math.round(info.dist)} m${info.cargo ? '  ·  ' + info.cargo : ''}`;
      this.set('spySub', sub, (v) => (this.spySub.textContent = String(v)));
      (this.spyHp.firstChild as HTMLElement).style.width = Math.round(info.hp * 100) + '%';
      this.spyTag.classList.toggle('hostile', info.hostile);
      this.set('spyMark', info.tagged ? 'Marked' : '', (v) => (this.spyMark.textContent = String(v)));
    }
  }

  fleet(rows: { name: string; order: string; hp: number }[]) {
    const key = rows.map((r) => r.name + r.order + Math.round(r.hp * 10)).join('|');
    if (this.last.fleet === key) return; this.last.fleet = key;
    this.fleetEl.replaceChildren();
    for (const r of rows) {
      const row = h('div', 'sf-row', this.fleetEl);
      row.append(icon('ship', 30));
      const t = h('div', 'sf-t', row); h('div', 'sf-name', t, r.name); h('div', 'sf-order', t, r.order);
      const hp = h('div', 'sf-hp', t); h('i', '', hp).style.width = Math.round(r.hp * 100) + '%';
    }
  }

  morale() { const c = G ? [G.captain, ...G.crew.filter((x) => !x.dead)] : []; return c.length ? c.reduce((a, x) => a + (x.morale ?? 60), 0) / c.length : 60; }

  destroy() { this.chips.destroy(); this.dial?.destroy(); this.root.remove(); }
}

function pointName(off: number, noGo: number) {
  if (off < noGo) return 'In irons';
  if (off < noGo + 0.3) return 'Close-hauled';
  if (off < 1.35) return 'Close reach';
  if (off < 1.85) return 'Beam reach';
  if (off < 2.6) return 'Broad reach';
  return 'Running';
}
