// The sea chart (M / View): an aged parchment chart unrolled on the walnut chart table. Real coastlines inked from
// each island's measured shore field (land wash, coast line, stippled shallows, sounding contour), a portolan
// compass rose with rhumb lines, the Wall of Weather as a storm band, fog of war over unsailed water, the ship's
// wake as a dotted route, fleet + sighted ships, save shrines and a waypoint the HUD tape follows.
// KBM: drag pan · wheel zoom · LMB set waypoint · RMB clear · M / Esc close.
// Pad: LS pan · LB / RB zoom · A set waypoint at the crosshair · X clear · B / View close.
import { h, ui, glyph, padGlyph, iconURL, paperSheet, FocusNav } from '../ui';
import { texReady } from '../ui/textures';
import { input } from '../core/input';
import { audio } from '../core/audio';
import { G } from '../core/state';
import { clamp } from '../core/util';
import { ISLANDS, WORLD_RADIUS } from '../data/islands';
import { SEA } from '../data/sea';
import type { ShoreField } from '../gfx/ocean';

export interface ChartShip { x: number; z: number; heading: number; kind: 'player' | 'fleet' | 'hostile' | 'neutral'; name?: string }

const N = SEA.fog.cells, CELL = (WORLD_RADIUS * 2) / N;
const INK = 'rgba(48, 28, 12, ';

export class SeaChart {
  /** revealed fog cells */
  readonly fog = new Uint8Array(N * N);
  route: number[] = [];
  waypoint: { x: number; z: number } | null = null;
  isOpen = false;
  private el: HTMLElement | null = null;
  private cv: HTMLCanvasElement | null = null;
  private g: CanvasRenderingContext2D | null = null;
  private nav: FocusNav | null = null;
  private fields = new Map<string, ShoreField>();
  private art = new Map<string, HTMLCanvasElement>();
  private paper: HTMLCanvasElement | null = null;
  private brush: HTMLCanvasElement;
  private icons: Record<string, HTMLImageElement> = {};
  // view: centre (world) + zoom (chart px per m)
  private cx = 0; private cz = 0; private zoom = 1; private fit = 1;
  private size = 800;
  private drag: { x: number; y: number; moved: number } | null = null;
  private ships: ChartShip[] = [];
  private dirty = true;
  private drawT = 0;
  private lastRoute = { x: 1e9, z: 1e9 };
  private openT = 0;

  constructor() {
    const b = (this.brush = document.createElement('canvas')); b.width = b.height = 64;
    const g = b.getContext('2d')!; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    for (const n of ['ship', 'skull', 'anchor', 'save', 'flag']) { const im = new Image(); im.src = iconURL(n, 96, 'ink'); this.icons[n] = im; }
  }

  /** coastlines from the ocean's measured fields */
  setFields(list: { id: string; field: ShoreField | undefined }[]) { for (const f of list) if (f.field) this.fields.set(f.id, f.field); }

  // ------------------------------------------------------------------------------------------------ fog + route (persisted in G.flags)
  load() {
    this.fog.fill(0);
    const s = G?.flags?.seaFog as string | undefined;
    if (s) { try { const bin = atob(s); for (let i = 0; i < N * N; i++) this.fog[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1; } catch { /* fresh */ } }
    const r = G?.flags?.seaRoute as string | undefined;
    this.route = r ? r.split(';').flatMap((p) => p.split(',').map(Number)).filter((v) => Number.isFinite(v)) : [];
    const w = G?.flags?.seaWaypoint as string | undefined;
    this.waypoint = w ? { x: +w.split(',')[0], z: +w.split(',')[1] } : null;
    // known islands are charted
    for (const d of ISLANDS) if (G?.discovered?.includes(d.id)) this.reveal(d.x, d.z, d.radius + 60);
  }
  save() {
    if (!G) return;
    const bytes = new Uint8Array(Math.ceil((N * N) / 8));
    for (let i = 0; i < N * N; i++) if (this.fog[i]) bytes[i >> 3] |= 1 << (i & 7);
    let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
    G.flags.seaFog = btoa(bin);
    const pts: string[] = []; for (let i = 0; i < this.route.length; i += 2) pts.push(Math.round(this.route[i]) + ',' + Math.round(this.route[i + 1]));
    G.flags.seaRoute = pts.join(';');
    if (this.waypoint) G.flags.seaWaypoint = Math.round(this.waypoint.x) + ',' + Math.round(this.waypoint.z); else delete G.flags.seaWaypoint;
  }
  /** sail-by reveal; returns true if new water was charted */
  reveal(x: number, z: number, r: number) {
    let any = false;
    const i0 = Math.floor((x - r + WORLD_RADIUS) / CELL), i1 = Math.floor((x + r + WORLD_RADIUS) / CELL);
    const j0 = Math.floor((z - r + WORLD_RADIUS) / CELL), j1 = Math.floor((z + r + WORLD_RADIUS) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
      const cx = -WORLD_RADIUS + (i + 0.5) * CELL, cz = -WORLD_RADIUS + (j + 0.5) * CELL;
      if ((cx - x) ** 2 + (cz - z) ** 2 > r * r) continue;
      const k = j * N + i; if (!this.fog[k]) { this.fog[k] = 1; any = true; }
    }
    if (any) this.dirty = true;
    return any;
  }
  revealed(x: number, z: number) { const i = Math.floor((x + WORLD_RADIUS) / CELL), j = Math.floor((z + WORLD_RADIUS) / CELL); return i >= 0 && j >= 0 && i < N && j < N && !!this.fog[j * N + i]; }
  track(x: number, z: number) {
    if (Math.hypot(x - this.lastRoute.x, z - this.lastRoute.z) < 28) return;
    this.lastRoute.x = x; this.lastRoute.z = z;
    this.route.push(x, z);
    if (this.route.length > 1400) this.route.splice(0, 2);
  }

  // ------------------------------------------------------------------------------------------------ open / close
  async open(ships: ChartShip[]) {
    if (this.isOpen) return;
    this.isOpen = true; this.ships = ships; this.dirty = true; this.openT = 0;
    await texReady.catch(() => undefined);
    if (!this.isOpen) return;
    const layer = ui.layer('panel');
    const root = (this.el = h('div', 'sea-chart', layer));
    h('div', 'sc-table', root);
    const sheet = h('div', 'sc-sheet', root);
    const S = (this.size = Math.round(Math.min(innerHeight * 0.84, innerWidth * 0.62)));
    const cv = (this.cv = h('canvas', 'sc-map', sheet) as HTMLCanvasElement);
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = cv.height = Math.round(S * dpr); cv.style.width = cv.style.height = S + 'px';
    this.g = cv.getContext('2d')!; this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    h('div', 'sc-roll top', sheet); h('div', 'sc-roll bot', sheet);
    for (const [x, y] of [[-26, -8], [S - 30, -8], [-26, S - 50], [S - 30, S - 50]]) { const w = h('div', 'sc-weight', sheet); w.style.left = x + 'px'; w.style.top = y + 'px'; }
    const leg = h('div', 'sc-legend', root);
    const item = (k: HTMLElement[], t: string) => { const s = h('span', '', leg); s.append(...k); h('span', '', s, ' ' + t); };
    item([glyph({ kind: 'mouse', label: 'LMB' }, { cls: 'kbm-only' }), padGlyph('A', 'xbox', { cls: 'pad-only' })], 'Set course');
    item([glyph({ kind: 'mouse', label: 'RMB' }, { cls: 'kbm-only' }), padGlyph('X', 'xbox', { cls: 'pad-only' })], 'Clear');
    item([glyph({ kind: 'mouse', label: 'MMB' }, { cls: 'kbm-only' }), padGlyph('LB', 'xbox', { cls: 'pad-only' }), padGlyph('RB', 'xbox', { cls: 'pad-only' })], 'Zoom');
    item([glyph('map')], 'Close');
    if (!this.paper) this.paper = paperSheet(S / 2, S / 2, { tone: 'parch', edge: 'deckle', seed: 41, folds: 2, stains: 3, vignette: 0.7 });
    // frame on the ship, fit the whole sea
    this.fit = S / (WORLD_RADIUS * 2.08);
    this.zoom = this.fit * 1.6;
    const me = ships.find((s) => s.kind === 'player');
    this.cx = me?.x ?? 0; this.cz = me?.z ?? 0; this.clampView();
    cv.addEventListener('pointerdown', this.onDown); addEventListener('pointerup', this.onUp); addEventListener('pointermove', this.onMove);
    cv.addEventListener('wheel', this.onWheel, { passive: false });
    cv.addEventListener('contextmenu', (e) => { e.preventDefault(); this.waypoint = null; this.dirty = true; audio.sfx('paper_rustle', { vol: 0.5 }); });
    cv.classList.add('ui-block'); root.classList.add('ui-block');
    this.nav = new FocusNav(root, { onBack: () => this.close() });
    requestAnimationFrame(() => root.classList.add('on'));
    audio.sfx('scroll_open', { vol: 0.8 });
    if (document.pointerLockElement) document.exitPointerLock();
    input.padCursor = false;
  }
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.nav?.destroy(); this.nav = null;
    removeEventListener('pointerup', this.onUp); removeEventListener('pointermove', this.onMove);
    const el = this.el; this.el = null; this.cv = null; this.g = null;
    if (el) { el.classList.remove('on'); setTimeout(() => el.remove(), 320); }
    audio.sfx('page_turn', { vol: 0.7 });
    this.save();
  }

  private onDown = (e: PointerEvent) => { if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, moved: 0 }; };
  private onMove = (e: PointerEvent) => {
    if (!this.drag) return;
    const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag.x = e.clientX; this.drag.y = e.clientY; this.drag.moved += Math.abs(dx) + Math.abs(dy);
    this.cx -= dx / this.zoom; this.cz -= dy / this.zoom; this.clampView(); this.dirty = true;
  };
  private onUp = (e: PointerEvent) => {
    const d = this.drag; this.drag = null;
    if (!d || d.moved > 6 || !this.cv || e.button !== 0) return;
    const r = this.cv.getBoundingClientRect();
    const k = this.size / r.width;
    this.setWaypoint(this.toWorldX((e.clientX - r.left) * k), this.toWorldZ((e.clientY - r.top) * k));
  };
  private onWheel = (e: WheelEvent) => { e.preventDefault(); this.zoomBy(e.deltaY > 0 ? 1 / 1.15 : 1.15); };
  private zoomBy(f: number) { this.zoom = clamp(this.zoom * f, this.fit, this.fit * 6); this.clampView(); this.dirty = true; }
  private setWaypoint(x: number, z: number) {
    if (Math.hypot(x, z) > WORLD_RADIUS * 0.98) return;
    this.waypoint = { x, z }; this.dirty = true; audio.sfx('stamp', { vol: 0.6 });
  }
  private clampView() { const lim = WORLD_RADIUS - this.size / 2 / this.zoom; const L = Math.max(0, lim); this.cx = clamp(this.cx, -L, L); this.cz = clamp(this.cz, -L, L); }
  private toX(x: number) { return this.size / 2 + (x - this.cx) * this.zoom; }
  private toY(z: number) { return this.size / 2 + (z - this.cz) * this.zoom; }
  private toWorldX(px: number) { return this.cx + (px - this.size / 2) / this.zoom; }
  private toWorldZ(py: number) { return this.cz + (py - this.size / 2) / this.zoom; }

  /** per frame while open: pad + keys; returns true when it closed this frame */
  update(dt: number, ships: ChartShip[]) {
    if (!this.isOpen) return false;
    this.openT += dt;
    this.ships = ships;
    if (this.openT > 0.25 && (input.pressed('map') || input.key('KeyM'))) { this.close(); return true; }
    const m = input.axis2('move');
    if (m.x || m.y) { const sp = 420 * dt / (this.zoom / this.fit); this.cx += m.x * sp; this.cz += m.y * sp; this.clampView(); this.dirty = true; }
    if (input.pressed('tabR') && input.device === 'pad' || input.pressed('zoomIn')) this.zoomBy(1.3);
    if (input.pressed('tabL') && input.device === 'pad' || input.pressed('zoomOut')) this.zoomBy(1 / 1.3);
    if (input.mouse.down[1] && input.mouse.dy) this.zoomBy(1 - input.mouse.dy * 0.01);
    if (input.device === 'pad') {
      if (input.pressed('confirm')) this.setWaypoint(this.cx, this.cz);
      if (input.pressed('interact')) { this.waypoint = null; this.dirty = true; }
    }
    // redraw on change, and a few times a second for the moving ships
    this.drawT -= dt;
    if (this.g && (this.dirty || this.drawT <= 0)) { this.dirty = false; this.drawT = 0.12; this.draw(); }
    return false;
  }

  // ------------------------------------------------------------------------------------------------ drawing
  private islandArt(id: string): HTMLCanvasElement | null {
    const cached = this.art.get(id); if (cached) return cached;
    const f = this.fields.get(id); if (!f) return null;
    const n = f.n, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d')!; const img = g.createImageData(n, n); const d = img.data;
    const step = f.size / (n - 1);
    const def = ISLANDS.find((x) => x.id === id);
    const shelf = Math.max(14, (def?.radius ?? 40) * 0.45);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const sd = f.sd[j * n + i], k = (j * n + i) * 4;
      const nz = (Math.sin(i * 0.71 + j * 0.37) * Math.sin(i * 0.13 - j * 0.29) + Math.sin(i * 1.9 + j * 2.3) * 0.3) * 0.5 + 0.5;
      let r = 0, gg = 0, b = 0, a = 0;
      if (sd < 0) { // land: a green-umber wash, darker inland, hachured hills
        const inland = clamp(-sd / 40, 0, 1);
        r = 118 - inland * 30; gg = 112 - inland * 22; b = 62 - inland * 14; a = 150 + inland * 50 + nz * 25;
        if (inland > 0.3 && ((i + j * 3) % 7 === 0) && nz > 0.45) { r = 60; gg = 44; b = 22; a = 140; }
      } else if (sd < shelf) { // shallows: stippled blue-grey
        const t = sd / shelf;
        const st = ((i * 7 + j * 13) % 5 === 0) && nz > t * 0.8 ? 1 : 0;
        r = 70; gg = 92; b = 100; a = (1 - t) * 60 + st * 90;
      }
      // the coast: a firm ink line
      const cw = 1.4 * Math.max(1, step);
      if (Math.abs(sd) < cw) { const t = 1 - Math.abs(sd) / cw; r = 46; gg = 28; b = 12; a = Math.max(a, 235 * t); }
      // a dotted sounding contour off the coast
      const cd = Math.abs(sd - shelf * 1.7);
      if (cd < step * 0.9 && ((i + j) & 3) === 0) { r = 60; gg = 40; b = 20; a = Math.max(a, 130); }
      d[k] = r; d[k + 1] = gg; d[k + 2] = b; d[k + 3] = a;
    }
    g.putImageData(img, 0, 0);
    this.art.set(id, c);
    return c;
  }

  private draw() {
    const g = this.g!, S = this.size;
    g.clearRect(0, 0, S, S);
    if (this.paper) g.drawImage(this.paper, 0, 0, S, S);
    // sea wash: deepest blue at the centre of the charted area fades toward the edges of the sheet
    g.fillStyle = 'rgba(60, 90, 110, 0.08)'; g.fillRect(0, 0, S, S);
    // rhumb lines from a rose
    const rx = this.toX(-560), ry = this.toY(560);
    g.save(); g.lineWidth = 0.8;
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; g.strokeStyle = i % 4 === 0 ? INK + '0.22)' : i % 2 ? 'rgba(140, 40, 20, 0.12)' : 'rgba(40, 90, 60, 0.14)'; g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx + Math.cos(a) * S * 2, ry + Math.sin(a) * S * 2); g.stroke(); }
    g.restore();
    // the Wall of Weather
    const R = WORLD_RADIUS * this.zoom, ox = this.toX(0), oy = this.toY(0);
    g.save();
    for (let k = 0; k < 5; k++) { g.strokeStyle = `rgba(40, 40, 50, ${0.16 + k * 0.05})`; g.lineWidth = 3 + k * 3; g.setLineDash([2 + k * 4, 6 + k * 3]); g.beginPath(); g.arc(ox, oy, R - 10 * this.zoom + k * 8 * this.zoom, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = 'rgba(30, 30, 40, 0.22)'; g.beginPath(); g.arc(ox, oy, R + 2000, 0, Math.PI * 2); g.arc(ox, oy, R + 30 * this.zoom, 0, Math.PI * 2, true); g.fill('evenodd');
    g.restore();
    // islands (charted only)
    for (const d of ISLANDS) {
      if (!G?.discovered?.includes(d.id)) continue;
      const f = this.fields.get(d.id), art = this.islandArt(d.id);
      if (f && art) { g.imageSmoothingEnabled = true; g.drawImage(art, this.toX(f.x0), this.toY(f.z0), f.size * this.zoom, f.size * this.zoom); }
      else { g.fillStyle = 'rgba(110, 100, 60, 0.6)'; g.beginPath(); g.arc(this.toX(d.x), this.toY(d.z), d.radius * this.zoom, 0, Math.PI * 2); g.fill(); }
    }
    // fog of war: darker, mottled paper over unsailed water, soft edges
    this.drawFog(g, S);
    // route
    if (this.route.length >= 4) {
      g.save(); g.strokeStyle = 'rgba(120, 30, 14, 0.7)'; g.lineWidth = 2; g.setLineDash([2, 6]); g.lineCap = 'round';
      g.beginPath(); for (let i = 0; i < this.route.length; i += 2) { const x = this.toX(this.route[i]), y = this.toY(this.route[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke(); g.restore();
    }
    // names, shrines
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const d of ISLANDS) {
      if (!G?.discovered?.includes(d.id)) continue;
      const x = this.toX(d.x), y = this.toY(d.z + d.radius) + 18;
      g.font = (this.zoom > this.fit * 2.4 ? 32 : 24) + 'px Alagard';
      g.lineWidth = 4; g.strokeStyle = 'rgba(232, 216, 180, 0.8)'; g.strokeText(d.name, x, y);
      g.fillStyle = INK + '0.92)'; g.fillText(d.name, x, y);
      if (d.saveZone && this.icons.save.complete) g.drawImage(this.icons.save, this.toX(d.x + d.radius * 0.8) - 12, this.toY(d.z - d.radius * 0.8) - 12, 24, 24);
    }
    // the rose itself
    this.drawRose(g, rx, ry, 70);
    // title cartouche
    g.save(); g.textAlign = 'left';
    g.font = '48px Alagard'; g.fillStyle = INK + '0.9)'; g.fillText('The Cradle Shoals', 34, 50);
    g.font = '24px Alagard'; g.fillStyle = INK + '0.7)'; g.fillText('of the Wide Brine', 38, 86);
    g.restore();
    // scale bar
    { const m = 100, w = m * this.zoom, x0 = S - 40 - w, y0 = S - 46; g.fillStyle = INK + '0.85)'; g.fillRect(x0, y0, w, 3); for (let i = 0; i <= 4; i++) g.fillRect(x0 + (w * i) / 4 - 1, y0 - 5, 2, 8); g.font = '16px Alagard'; g.textAlign = 'center'; g.fillText('100 fathoms of sea', x0 + w / 2, y0 + 18); }
    // waypoint: an X in red ink
    if (this.waypoint) {
      const x = this.toX(this.waypoint.x), y = this.toY(this.waypoint.z), s = 12;
      g.save(); g.strokeStyle = 'rgba(150, 24, 10, 0.95)'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke(); g.restore();
    }
    // ships
    for (const s of this.ships) {
      if (s.kind !== 'player' && s.kind !== 'fleet' && !this.revealed(s.x, s.z)) continue;
      const x = this.toX(s.x), y = this.toY(s.z);
      const im = s.kind === 'hostile' ? this.icons.skull : this.icons.ship;
      const sz = s.kind === 'player' ? 40 : 28;
      g.save(); g.translate(x, y);
      if (s.kind !== 'hostile') g.rotate(Math.PI - s.heading);
      if (s.kind === 'player') { g.fillStyle = 'rgba(150, 30, 10, 0.22)'; g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fill(); }
      if (im.complete && im.naturalWidth) g.drawImage(im, -sz / 2, -sz / 2, sz, sz);
      else { g.fillStyle = INK + '0.9)'; g.beginPath(); g.moveTo(0, -sz / 2); g.lineTo(sz / 3, sz / 2); g.lineTo(-sz / 3, sz / 2); g.closePath(); g.fill(); }
      g.restore();
    }
    // pad crosshair
    if (input.device === 'pad') { g.strokeStyle = INK + '0.7)'; g.lineWidth = 1.5; g.beginPath(); g.arc(S / 2, S / 2, 14, 0, Math.PI * 2); g.moveTo(S / 2 - 22, S / 2); g.lineTo(S / 2 + 22, S / 2); g.moveTo(S / 2, S / 2 - 22); g.lineTo(S / 2, S / 2 + 22); g.stroke(); }
  }

  private fogCv: HTMLCanvasElement | null = null;
  private drawFog(g: CanvasRenderingContext2D, S: number) {
    const f = this.fogCv ?? (this.fogCv = document.createElement('canvas'));
    if (f.width !== S) { f.width = f.height = S; }
    const fg = f.getContext('2d')!;
    fg.globalCompositeOperation = 'source-over'; fg.clearRect(0, 0, S, S);
    // mottled, darker aged paper
    fg.fillStyle = 'rgba(150, 120, 80, 0.86)'; fg.fillRect(0, 0, S, S);
    if (this.paper) { fg.globalAlpha = 0.55; fg.drawImage(this.paper, -S * 0.3, -S * 0.2, S * 1.6, S * 1.6); fg.globalAlpha = 1; }
    fg.fillStyle = 'rgba(70, 50, 30, 0.18)';
    for (let i = 0; i < 40; i++) { const x = ((i * 7919) % 997) / 997 * S, y = ((i * 104729) % 991) / 991 * S, r = 30 + ((i * 31) % 70); fg.beginPath(); fg.arc(x, y, r, 0, Math.PI * 2); fg.fill(); }
    // punch out the revealed cells with the soft brush
    fg.globalCompositeOperation = 'destination-out';
    const cs = CELL * this.zoom * 2.4;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!this.fog[j * N + i]) continue;
      const x = this.toX(-WORLD_RADIUS + (i + 0.5) * CELL), y = this.toY(-WORLD_RADIUS + (j + 0.5) * CELL);
      if (x < -cs || y < -cs || x > S + cs || y > S + cs) continue;
      fg.drawImage(this.brush, x - cs / 2, y - cs / 2, cs, cs);
    }
    fg.globalCompositeOperation = 'source-over';
    g.drawImage(f, 0, 0, S, S);
  }

  private drawRose(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
    g.save(); g.translate(x, y);
    g.strokeStyle = INK + '0.85)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, r * 0.86, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2, l = i % 8 === 0 ? 0.8 : i % 2 ? 0.95 : 0.9; g.beginPath(); g.moveTo(Math.cos(a) * r * l, Math.sin(a) * r * l); g.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86); g.stroke(); }
    const point = (a: number, len: number, w: number, dark: boolean) => {
      const ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
      for (const side of [1, -1]) {
        g.fillStyle = (side > 0) === dark ? INK + '0.9)' : 'rgba(236, 222, 186, 0.95)';
        g.beginPath(); g.moveTo(0, 0); g.lineTo(ca * len, sa * len); g.lineTo(px * w * side, py * w * side); g.closePath(); g.fill(); g.stroke();
      }
    };
    for (let i = 0; i < 8; i++) point((i / 8) * Math.PI * 2 + Math.PI / 8, r * 0.55, r * 0.09, false);
    for (let i = 0; i < 4; i++) point((i / 4) * Math.PI * 2 - Math.PI / 2, r * 0.98, r * 0.14, true);
    g.fillStyle = 'rgba(160, 40, 16, 0.95)'; g.beginPath(); g.arc(0, 0, r * 0.07, 0, Math.PI * 2); g.fill();
    g.font = '24px Alagard'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK + '0.95)'; g.fillText('N', 0, -r - 16);
    g.restore();
  }
}
