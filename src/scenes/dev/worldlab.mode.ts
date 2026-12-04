// Dev stage for the world art (GFX-WORLD): orbit/turntable around islands, ships, props and the texture atlas.
//   #dev=worldlab&what=island:mercy_rock&detail=near|far     #dev=worldlab&what=ship:starter|marine|magpie|dinghy|brig|galleon
//   #dev=worldlab&what=props      #dev=worldlab&what=tex      #dev=worldlab&what=glb
//   extra: &night=1  &cam=yaw,pitch,dist[,tx,ty,tz]  &spin=0  &wind=0.6  &dmg=0.5 (ship damage)  &fx=wake
// Mouse: LMB drag orbit, RMB drag pan, wheel zoom. Pad: RS orbit, LS pan, LT/RT zoom. Space toggles day/night, T turntable.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { el, damp } from '../../core/util';
import { WIND } from '../../gfx/toon';
import { WORLD } from '../../gfx/props/worldmat';
import { createSky, type Sky } from '../../gfx/sky';
import { createOcean, type Ocean } from '../../gfx/ocean';
import { buildShip, SHIP_PRESETS, type ShipModel } from '../../gfx/ship';
import { islandSea } from '../../gfx/island';
import { ISLAND } from '../../data/islands';
import { atlas, TEX_KEYS, texInfo } from '../../gfx/tex';
import { Kit } from '../../gfx/props/kit';
import { MODEL_NAMES, preloadModels, model, isModel, type ModelName } from '../../gfx/models';
import { prop, PROP_NAMES, scatter, type ScatterPoint } from '../../gfx/props';
import { buildIsland, preloadIsland, type IslandModel } from '../../gfx/island';
import { MODELS } from '../../gfx/models';

export const MODE_ID = 'worldlab';

class WorldLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.3, 4000);
  root!: HTMLElement;
  label!: HTMLElement;
  subject = new THREE.Group();
  sky!: Sky; ocean: Ocean | null = null; ship: ShipModel | null = null;
  hours = 14.5; radius = 40;
  yaw = 0.7; pitch = 0.42; dist = 30; target = new THREE.Vector3(0, 2, 0);
  yawT = 0.7; pitchT = 0.42; distT = 30; targetT = new THREE.Vector3(0, 2, 0);
  spin = true; night = 0; nightT = 0;
  updaters: ((dt: number) => void)[] = [];
  private drag: 0 | 1 | 2 = 0; private last = { x: 0, y: 0 };
  private onDown = (e: MouseEvent) => { this.drag = e.button === 2 ? 2 : 1; this.last = { x: e.clientX, y: e.clientY }; this.spin = false; };
  private onUp = () => { this.drag = 0; };
  private onMove = (e: MouseEvent) => {
    if (!this.drag) return; const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y; this.last = { x: e.clientX, y: e.clientY };
    if (this.drag === 1) { this.yawT -= dx * 0.006; this.pitchT = Math.max(-0.2, Math.min(1.45, this.pitchT + dy * 0.004)); }
    else { const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.targetT.addScaledVector(r, -dx * this.dist * 0.0015).addScaledVector(f, -dy * this.dist * 0.0015); }
  };

  async enter(p: Record<string, string> = {}) {
    this.scene.clear(); this.updaters = []; this.labels = []; this.subject = new THREE.Group(); this.scene.add(this.subject);
    this.root = el('div', 'worldlab', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;font-family:var(--font-pixel, monospace);';
    this.label = el('div', '', this.root); this.label.style.cssText = 'position:absolute;left:16px;top:12px;font-size:16px;color:#f2e6cf;text-shadow:0 2px 0 #000,0 0 6px #000;white-space:pre;';
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    if (p.night === '1') { this.night = this.nightT = 1; }
    if (p.time) this.hours = +p.time;
    this.setupStage(p);
    if (p.wind) WIND.strength.value = +p.wind;
    if (p.spin === '0') this.spin = false;
    const what = p.what || 'props';
    let info = '';
    try { info = await this.build(what, p); } catch (e) { console.error(e); info = 'ERROR ' + e; }
    if (p.cam) { const [y, pi, d, tx, ty, tz] = p.cam.split(',').map(Number); this.yaw = this.yawT = y; this.pitch = this.pitchT = pi; this.dist = this.distT = d; if (tx != null && !isNaN(tx)) this.target.set(tx, ty, tz), this.targetT.set(tx, ty, tz); }
    this.label.textContent = `WORLDLAB  ${what}${p.detail ? '  ' + p.detail : ''}\n${info}`;
    (window as any).__worldlab = this;
  }

  setupStage(p: Record<string, string>) {
    // the real sky (GFX-SEA): HDRI dome, sun/moon key light with shadows, IBL environment, fog, grade
    this.sky = createSky(this.scene, { shadows: true, fog: true, time: this.night > 0.5 ? 22 : this.hours, environment: true });
    if (p.sea !== '0' && /^(island|ship)/.test(p.what ?? '')) this.ocean = createOcean(this.scene);
  }
  fitShadow(radius: number, center = new THREE.Vector3()) { this.radius = radius; this.sky.setFocus(center, radius); }

  async build(what: string, p: Record<string, string>): Promise<string> {
    if (what === 'tex') return this.buildTexSheet();
    if (what === 'kit') return this.buildKitTest();
    if (what === 'glb') return this.buildGlbSheet(p);
    if (what.startsWith('model:')) return this.buildOneModel(what.slice(6).split(','), p);
    if (what === 'cluster') return this.buildCluster(p);
    if (what === 'grove') return this.buildGrove(p);
    if (what === 'props' || what === 'big') return this.buildPropSheet(what === 'big', p);
    if (what.startsWith('prop:')) return this.buildOneProp(what.slice(5), p);
    if (what.startsWith('island:')) return this.buildIslandView(what.slice(7), p);
    if (what.startsWith('ship:')) return this.buildShipView(what.slice(5), p);
    return 'unknown subject';
  }

  island: IslandModel | null = null;
  async buildIslandView(id: string, p: Record<string, string>) {
    const tp = performance.now(); if (p.preload !== '0') await preloadIsland(id); const msPre = performance.now() - tp;
    const t0 = performance.now();
    const isl = buildIsland(id, { detail: p.detail === 'far' ? 'far' : 'near' }); this.island = isl;
    const ms = performance.now() - t0; await isl.ready;
    if (this.ocean && ISLAND[id]) this.ocean.setIslands([{ ...islandSea({ ...ISLAND[id], x: 0, z: 0 }) }]);
    this.subject.add(isl.group);
    const R = isl.def.radius;
    if (p.nav === '1' && isl.navGrid) this.subject.add(isl.navGrid.debugMesh());
    if (p.anchors === '1') {
      const mk = (v: THREE.Vector3, c: number) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 6, 6), new THREE.MeshBasicMaterial({ color: c })); m.position.copy(v).add(new THREE.Vector3(0, 3, 0)); this.subject.add(m); };
      for (const [k, v] of Object.entries(isl.anchors)) { if (v instanceof THREE.Vector3) mk(v, k === 'dock' ? 0x2060ff : k === 'spawn' ? 0x20ff60 : k === 'shrine' ? 0xff20ff : 0xffff20); else if (v && k !== 'shops') for (const w of Object.values(v)) mk(w, 0x20e0ff); }
      for (const v of Object.values(isl.anchors.shops)) mk(v, 0xff4020);
    }
    if (p.cols === '1') {
      const g = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ color: 0xff3030, wireframe: true });
      for (const c of isl.colliders) { const m = c.type === 'circle' ? new THREE.Mesh(new THREE.CylinderGeometry(c.r ?? 0.5, c.r ?? 0.5, c.h ?? 2, 12, 1, true), mat) : new THREE.Mesh(new THREE.BoxGeometry(c.w ?? 1, c.h ?? 2, c.d ?? 1), mat); m.position.set(c.x, (c.y ?? isl.heightAt(c.x, c.z)) + (c.h ?? 2) / 2, c.z); m.rotation.y = c.rot ?? 0; g.add(m); }
      const wm = new THREE.MeshBasicMaterial({ color: 0x30a0ff, wireframe: true }), um = new THREE.MeshBasicMaterial({ color: 0xffa020, wireframe: true });
      for (const w of isl.walks) { const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, 0.05, w.d), w.upper ? um : wm); m.position.set(w.x, (w.y0 + (w.y1 ?? w.y0)) / 2, w.z); m.rotation.order = "YXZ"; m.rotation.y = w.rot ?? 0; if (w.y1 != null) m.rotation.x = Math.atan2(w.y1 - w.y0, w.d) * -1; g.add(m); }
      this.subject.add(g);
    }
    const tgt = p.at ? (isl.anchors[p.at] as THREE.Vector3 | undefined) : undefined;
    this.target.set(tgt?.x ?? isl.sea.x, (tgt?.y ?? 0) + 2, tgt?.z ?? isl.sea.z); this.targetT.copy(this.target);
    this.dist = this.distT = tgt ? 40 : R * 2.6; this.pitch = this.pitchT = 0.62;
    this.fitShadow(R * 1.25, new THREE.Vector3(isl.sea.x, 0, isl.sea.z));
    this.updaters.push((dt) => isl.update(dt, this.night, this.target));
    let verts = 0; isl.group.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g && (m as THREE.Mesh).isMesh && !m.userData.isOutline) verts += g.attributes.position.count * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1); });
    const nOpen = isl.navGrid ? isl.navGrid.open.reduce((a, b) => a + b, 0) : 0;
    const anchors = Object.keys(isl.anchors).filter((k) => k !== 'shops').join(' ');
    return `${isl.def.name}  preload ${msPre.toFixed(0)}ms  build ${ms.toFixed(0)}ms  pieces ${isl.pieces.length}  draws~${isl.drawEstimate}  verts ${(verts / 1000).toFixed(0)}k  colliders ${isl.colliders.length}  walks ${isl.walks.length}  lights ${isl.lights.length}  nav ${nOpen}\nanchors: ${anchors}\nshops: ${Object.keys(isl.anchors.shops).join(' ')}`;
  }
  buildShipView(id: string, p: Record<string, string>) {
    const t0 = performance.now();
    const ship = buildShip(SHIP_PRESETS[id as keyof typeof SHIP_PRESETS] ? id as keyof typeof SHIP_PRESETS : 'starter'); this.ship = ship;
    const ms = performance.now() - t0; this.subject.add(ship.group);
    if (p.dmg) ship.setDamage(+p.dmg);
    if (p.rails) for (const i of p.rails.split('.').map(Number)) ship.rails[i]?.break();
    const b = ship.bounds; const L = b.max.z - b.min.z;
    this.target.set(0, ship.deckY + 1.5, (b.min.z + b.max.z) / 2); this.targetT.copy(this.target); this.dist = this.distT = +(p.dist ?? L * 1.5 + 6); this.pitch = this.pitchT = +(p.pitch ?? 0.42);
    if (p.yaw) { this.yaw = this.yawT = +p.yaw; this.spin = false; }
    this.fitShadow(L * 0.8 + 4, this.target.clone());
    this.updaters.push((dt) => { ship.setWind(new THREE.Vector2(1, 0.3), +(p.wind ?? 0.7)); ship.update(dt, this.night); });
    let tris = 0; ship.group.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g && (m as THREE.Mesh).isMesh) tris += (g.index ? g.index.count : g.attributes.position.count) / 3; });
    if (p.grid === '1') this.subject.add(ship.debugGrid());
    return `${ship.design.name} (${ship.design.hull} ${ship.design.grid.w}x${ship.design.grid.l})  build ${ms.toFixed(0)}ms  tris ${tris}  draws ${ship.drawCount}  rails ${ship.rails.length}  parts ${ship.partObjects.size}  deckY ${ship.deckY.toFixed(2)}`;
  }
  buildTexSheet() {
    const A = atlas(); const per = 10; const k = new Kit(1);
    TEX_KEYS.forEach((key, i) => { const x = (i % per) * 2.4 - per * 1.2, z = Math.floor(i / per) * 2.4 - 8; const inf = texInfo(key); const asp = inf.h / inf.w; k.plane(2, 2 * asp, { t: key, su: inf.wrap ? 2 * 32 / inf.w : 1, sv: inf.wrap ? 2 * asp * 32 / inf.h : 1 }, x, 0.05, z, -Math.PI / 2); });
    const m = k.build('cutout', { shadows: false }); this.subject.add(m);
    this.scene.background = new THREE.Color(0x30343c);
    this.yaw = this.yawT = 0; this.pitch = this.pitchT = 1.45; this.dist = this.distT = 34; this.target.set(0, 0, 2); this.targetT.copy(this.target); this.spin = false;
    this.fitShadow(40);
    return `${TEX_KEYS.length} textures, atlas ${A.size}px`;
  }
  labels: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  addLabel(text: string, pos: THREE.Vector3) { const e = el('div', '', this.root); e.textContent = text; e.style.cssText = 'position:absolute;font-size:16px;color:#fff;text-shadow:0 2px 0 #000,0 0 4px #000;transform:translate(-50%,0);white-space:nowrap;'; this.labels.push({ el: e, pos }); }
  ground(size: number, color = 0xcdb894, y = 0.0) { const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.95 })); g.position.y = y; g.receiveShadow = true; this.subject.add(g); return g; }
  static BIG = new Set(['lighthouse', 'giant_rib', 'vertebra', 'giant_skull', 'crab_shell_arena', 'crab_leg', 'crab_claw', 'stone_head', 'temple_steps', 'fort_wall', 'fort_tower', 'fort_gate', 'warehouse', 'slipway', 'dock', 'cliff', 'tree']);
  buildPropSheet(big: boolean, p: Record<string, string>) {
    const names = PROP_NAMES.filter((n) => WorldLab.BIG.has(n) === big);
    const items = names.map((n) => { const g = prop(n, { seed: 3, lit: p.night === '1', len: n === 'dock' ? 10 : n === 'laundry' ? 4 : n === 'bunting' ? 5 : undefined }); return { n, g, w: Math.max(1.2, (g.userData.size?.[0] ?? 2)), d: Math.max(1.2, g.userData.size?.[1] ?? 2) }; });
    const rowW = big ? 110 : 30; let x = 0, z = 0, rowD = 0; const gap = big ? 6 : 1.4;
    for (const it of items) {
      if (x + it.w > rowW) { x = 0; z += rowD + gap; rowD = 0; }
      it.g.position.set(x + it.w / 2 - rowW / 2, 0, z + it.d / 2); this.subject.add(it.g); this.addLabel(it.n, new THREE.Vector3(x + it.w / 2 - rowW / 2, 0, z + it.d + 0.4));
      x += it.w + gap; rowD = Math.max(rowD, it.d);
    }
    const depth = z + rowD; this.ground(Math.max(rowW, depth) + 30).position.set(0, 0, depth / 2);
    this.target.set(0, 1, depth / 2); this.targetT.copy(this.target); this.dist = this.distT = big ? 120 : 34; this.pitch = this.pitchT = 0.75; this.yaw = this.yawT = 0; this.spin = false;
    this.fitShadow(Math.max(rowW, depth) * 0.7, new THREE.Vector3(0, 0, depth / 2));
    return `${items.length} props`;
  }
  buildOneProp(name: string, p: Record<string, string>) {
    const o = p.o ? JSON.parse(decodeURIComponent(p.o)) : {}; const g = prop(name, { seed: +(p.seed || 3), lit: p.night === '1', ...o }); this.subject.add(g);
    const box = new THREE.Box3(); g.updateMatrixWorld(true); g.traverse((m) => { if ((m as THREE.Mesh).isMesh && !m.parent?.userData.dynamic && !m.userData.isOutline) box.expandByObject(m, false); }); const sz = box.getSize(new THREE.Vector3()); const r = Math.max(sz.x, sz.y, sz.z);
    this.ground(r * 6 + 10); this.target.set(0, sz.y * 0.4, 0); this.targetT.copy(this.target); this.dist = this.distT = r * 1.8 + 2; this.fitShadow(r + 4);
    if (p.grass) { const pts: ScatterPoint[] = []; for (let i = 0; i < 400; i++) pts.push({ x: (Math.random() - 0.5) * r * 3, y: 0, z: (Math.random() - 0.5) * r * 3, ry: Math.random() * 6, s: 0.7 + Math.random() * 0.6 }); this.subject.add(scatter('grass', pts)); }
    const ud = g.userData; return `${name}  collider ${JSON.stringify(ud.collider)}  ${ud.breakable ? 'breakable ' : ''}${ud.throwable ? 'throwable ' : ''}${ud.explosive ? 'explosive ' : ''}hp ${ud.hp}`;
  }
  async buildGlbSheet(p: Record<string, string>) {
    await preloadModels();
    const scale = p.real === '1' ? 1 : 0; let x = 0, z = 0, rowD = 0; const rowW = 4.2;
    for (const n of MODEL_NAMES) {
      const m = model(n); const sz = new THREE.Vector3(...MODELS[n].size);
      const k = scale ? 1 : Math.min(2.2, 0.55 / Math.max(sz.x, sz.y, sz.z)); m.scale.setScalar(k);
      if (x + sz.x * k > rowW) { x = 0; z += rowD + 0.25; rowD = 0; }
      m.position.set(x + sz.x * k / 2 - rowW / 2, 0, z); x += sz.x * k + 0.25; rowD = Math.max(rowD, sz.z * k);
      this.subject.add(m); if (p.names !== '0') this.addLabel(n, m.position.clone().add(new THREE.Vector3(0, 0, sz.z * k / 2 + 0.05)));
    }
    this.ground(10).position.set(0, 0.002, 1.5);
    this.dist = this.distT = 5.5; this.target.set(0, 0.2, 1.4); this.targetT.copy(this.target); this.pitch = this.pitchT = 0.62; this.yaw = this.yawT = 0; this.spin = false;
    this.fitShadow(6, new THREE.Vector3(0, 0, 1.5));
    return MODEL_NAMES.join(' ');
  }
  /** close-up of one or more GLB models side by side at real size: #dev=worldlab&what=model:barrel,chest,cannon */
  async buildOneModel(names: string[], p: Record<string, string>) {
    const ok = names.filter((n) => isModel(n)) as ModelName[]; await preloadModels(ok);
    let x = 0; const gap = +(p.gap ?? 0.35); const ws = ok.map((n) => MODELS[n].size[0]); const W = ws.reduce((a, b) => a + b, 0) + gap * (ok.length - 1);
    let H = 0, D = 0; let tris = 0;
    ok.forEach((n, i) => { const m = model(n); if (p.parts) { const keep = p.parts.split(',').map(Number); [...m.children].forEach((c, k) => { if (!keep.includes(k)) m.remove(c); }); } m.position.set(x + ws[i] / 2 - W / 2, 0, 0); x += ws[i] + gap; this.subject.add(m); H = Math.max(H, MODELS[n].size[1]); D = Math.max(D, MODELS[n].size[2]); tris += MODELS[n].tris; if (p.names === '1') this.addLabel(n, m.position.clone().add(new THREE.Vector3(0, 0, MODELS[n].size[2] / 2 + 0.1))); });
    this.ground(Math.max(W, D) * 8 + 6, 0xb8a888);
    const r = Math.max(W, H * 1.6, D); this.target.set(0, H * 0.42, 0); this.targetT.copy(this.target); this.dist = this.distT = r * 1.25 + 0.6; this.pitch = this.pitchT = +(p.pitch ?? 0.38); this.yaw = this.yawT = +(p.yaw ?? 0.55); this.spin = p.spin === '1';
    this.fitShadow(r + 2);
    return ok.map((n) => `${n} ${MODELS[n].tris}t ${MODELS[n].size.map((v) => v.toFixed(2)).join('x')}m`).join('  ') + `  total ${tris} tris`;
  }
  /** palm grove on 2k beach sand (vegetation reference shot at ~6 m): instanced palms, grass tufts, rocks, shrubs */
  async buildGrove(p: Record<string, string>) {
    const L = new THREE.TextureLoader(); const base = import.meta.env.BASE_URL + 'models/terrain/coast_sand_01_';
    const T = (suf: string, srgb: boolean) => { const t = L.load(base + suf + '.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60 / 5, 60 / 5); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const arm = T('arm', false); const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: T('diff', true), normalMap: T('nor', false), roughnessMap: arm, aoMap: arm, color: '#f4ead8' }));
    floor.receiveShadow = true; this.subject.add(floor);
    let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const palms: ScatterPoint[] = [[-2.5, -3], [2.2, -5.5], [5.5, -1.5], [-6, -7], [0.5, -10], [8, -8], [-4, 2.5], [9.5, 2]].map(([x, z], i) => ({ x, y: 0, z, ry: r() * 6.28, s: 0.85 + r() * 0.3 }));
    palms.forEach((pt, i) => this.subject.add(scatter('palm', [pt], { seed: i + 1, shadows: true })));
    const grass: ScatterPoint[] = []; for (let i = 0; i < 900; i++) { const x = (r() - 0.5) * 34, z = (r() - 0.62) * 30; if (Math.hypot(x - 1, z + 1) < 3.2) continue; grass.push({ x, y: 0, z, ry: r() * 6.28, s: 0.6 + r() * 0.8, tint: ['#ffffff', '#ece6cc', '#dcdcc0', '#cfc6a2'][i % 4] }); }
    this.subject.add(scatter('grass', grass, { variants: 2 }));
    [[-7.5, -3.5], [4.2, -9], [-1.5, -6.5], [11, -3]].forEach(([x, z], i) => this.subject.add(scatter('bush', [{ x, y: 0, z, ry: r() * 6.28, s: 0.9 + r() * 0.4 }], { seed: 11 + i * 7, shadows: true })));
    const low: ScatterPoint[] = []; for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 30, z = (r() - 0.7) * 24; if (Math.hypot(x - 1, z + 1) < 3.5) continue; low.push({ x, y: 0, z, ry: r() * 6.28, s: 0.8 + r() * 0.5 }); }
    this.subject.add(scatter('flowers', low, { variants: 6 })); this.subject.add(scatter('fern', low.slice(0, 14).map((q) => ({ ...q, x: q.x + 1.3, z: q.z - 0.8 })), { variants: 4 }));
    this.subject.add(scatter('rock', [{ x: 3.5, y: 0, z: 1.5, ry: 1, s: 0.5 }, { x: -1.5, y: 0, z: -1.2, ry: 2, s: 0.35 }, { x: 6.5, y: 0, z: -4, ry: 0.3, s: 0.7 }], { variants: 3, tint: 'grey', shadows: true }));
    this.target.set(0.8, 2.2, -2); this.targetT.copy(this.target); this.dist = this.distT = +(p.dist ?? 6); this.pitch = this.pitchT = +(p.pitch ?? 0.12); this.yaw = this.yawT = +(p.yaw ?? 0.2);
    this.fitShadow(14);
    return `grove ${palms.length} palms ${grass.length} tufts`;
  }
  /** dockside prop cluster on 2k weathered planks (before/after reference shot): stacked crates and barrels, one barrel
   *  on its side, chest, cannon, bucket, basket, lantern. Names missing from MODELS are skipped. */
  async buildCluster(p: Record<string, string>) {
    const want = ['barrel', 'crate', 'crate_small', 'chest', 'cannon', 'lantern_wood', 'bucket', 'basket_b', 'spade', 'stool'];
    const ok = want.filter((n) => isModel(n)) as ModelName[]; await preloadModels(ok);
    const S = (n: string): number[] => (isModel(n) ? MODELS[n as ModelName].size : [0, 0, 0]);
    let tris = 0;
    const put = (n: string, x: number, z: number, yaw: number, y = 0, lie = false) => {
      if (!isModel(n)) return; const m = model(n as ModelName); const g = new THREE.Group(); g.add(m); tris += MODELS[n as ModelName].tris;
      if (lie) { m.position.y = -S(n)[1] / 2; g.rotation.set(0, yaw, Math.PI / 2); g.position.set(x, y + S(n)[0] * 0.49, z); } else { g.rotation.y = yaw; g.position.set(x, y, z); }
      this.subject.add(g);
    };
    const bh = S('barrel')[1], ch = S('crate')[1];
    put('crate', -1.35, -0.35, 0.08); put('crate', -1.3, -0.32, 0.3, ch); put('lantern_wood', -1.28, -0.05, 0.5, ch * 2);
    put('crate_small', -0.55, -0.85, -0.3); put('stool', -0.55, 0.05, 0.8);
    put('barrel', 0.25, -0.45, 0.4); put('barrel', 1.0, -0.5, 1.3); put('barrel', 0.63, -0.47, 2.2, bh); put('barrel', 0.85, 0.6, 0.25, 0, true);
    put('chest', -0.45, 0.85, 0.45); put('bucket', 1.75, 0.3, 0.0); put('basket_b', -1.45, 0.75, 0.3); put('cannon', 2.35, -1.0, -0.75);
    const L = new THREE.TextureLoader(); const base = import.meta.env.BASE_URL + 'models/ship/weathered_planks_';
    const T = (suf: string, srgb: boolean) => { const t = L.load(base + suf + '.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40 / 2.2, 40 / 2.2); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const arm = T('arm', false);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: T('diff', true), normalMap: T('nor', false), roughnessMap: arm, aoMap: arm, color: '#e8dccc' }));
    floor.receiveShadow = true; this.subject.add(floor);
    this.target.set(0.6, 0.5, -0.1); this.targetT.copy(this.target); this.dist = this.distT = +(p.dist ?? 6.2); this.pitch = this.pitchT = +(p.pitch ?? 0.32); this.yaw = this.yawT = +(p.yaw ?? 0.42);
    this.fitShadow(5);
    return `cluster ${ok.length} models  ${tris} tris`;
  }
  buildKitTest() {
    const k = new Kit(3);
    k.boxB(4, 3, 3, { t: 'plaster', c: '#f2c6a0' }, 0, 0, 0);
    k.boxB(4.6, 0.4, 3.6, { t: 'stone' }, 0, -0.2, 0);
    k.box(1, 1.6, 0.1, { t: 'door', c: '#3a8fb0' }, -0.8, 0.8, 1.52);
    k.plane(0.9, 0.9, { t: 'window', e: 1 }, 1.0, 1.8, 1.53);
    k.box(5, 0.2, 2.2, { t: 'roof' }, 0, 3.6, 0.8, -0.5);
    k.box(5, 0.2, 2.2, { t: 'roof' }, 0, 3.6, -0.8, 0.5);
    k.cyl(0.45, 0.45, 1.1, 10, { t: 'wood', rot: true }, 3.4, 0.55, 1.2);
    k.rock(1.2, 0.8, 1, { t: 'rock' }, 4, -3.2, 0.3, 1.5);
    const m = k.build('solid', { ink: true }); this.subject.add(m);
    this.ground(30).position.y = 0.01;
    this.dist = this.distT = 14; this.target.set(0, 1.5, 0); this.targetT.copy(this.target);
    this.fitShadow(20);
    return `verts ${k.vertexCount}`;
  }

  exit() {
    engine.renderer.info.autoReset = true; this.island?.dispose(); this.island = null; this.ship?.dispose(); this.ship = null;
    this.ocean?.dispose(); this.ocean = null; this.sky?.dispose();
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove);
    this.root?.remove();
  }

  update(dt: number, realDt: number) {
    // input: pad + keys
    const look = input.axis2('look'); const mv = input.axis2('move');
    if (Math.abs(look.x) + Math.abs(look.y) > 0) { this.yawT -= look.x * realDt * 1.8; this.pitchT = Math.max(-0.2, Math.min(1.45, this.pitchT + look.y * realDt * 1.2)); this.spin = false; }
    if (input.device === 'pad' && Math.abs(mv.x) + Math.abs(mv.y) > 0) { const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.targetT.addScaledVector(r, mv.x * this.dist * realDt).addScaledVector(f, mv.y * this.dist * realDt); }
    const zoom = input.mouse.wheel + (input.trigger(7) - input.trigger(6)) * realDt * 8;
    if (zoom) this.distT = Math.max(2, Math.min(1500, this.distT * Math.pow(1.12, zoom)));
    if (input.key('Space') || input.pressed('companion')) this.nightT = this.nightT > 0.5 ? 0 : 1;
    if (input.key('KeyT')) this.spin = !this.spin;
    if (this.spin) this.yawT += realDt * 0.12;
    this.yaw = damp(this.yaw, this.yawT, 8, realDt); this.pitch = damp(this.pitch, this.pitchT, 8, realDt); this.dist = damp(this.dist, this.distT, 8, realDt);
    this.target.lerp(this.targetT, 1 - Math.exp(-8 * realDt));
    const cp = Math.cos(this.pitch);
    this.camera.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * cp * this.dist);
    this.camera.lookAt(this.target);
    this.camera.far = Math.max(1000, this.dist * 8); this.camera.updateProjectionMatrix();
    // day / night: the sky drives sun, sky light, fog and grade; lamps follow the dark
    this.night = damp(this.night, this.nightT, 3, realDt);
    this.sky.setTime(this.night > 0.5 ? 22 : this.hours);
    this.sky.update(dt, this.camera); this.ocean?.update(dt, this.camera);
    WORLD.lamps.value = 1 - this.sky.look.day;
    for (const f of this.updaters) f(dt);
    if (this.labels.length) { const v = new THREE.Vector3(); for (const l of this.labels) { v.copy(l.pos).project(this.camera); l.el.style.display = v.z > 1 ? 'none' : ''; l.el.style.left = ((v.x + 1) / 2) * innerWidth + 'px'; l.el.style.top = ((1 - v.y) / 2) * innerHeight + 'px'; } }
    this.subject.traverse((o) => { if (o.userData.tick) o.userData.tick(dt, this.night); });
    const R = engine.renderer; R.info.autoReset = false;
    if (this.label) { this.label.dataset.calls = String(R.info.render.calls); this.label.dataset.tris = String(R.info.render.triangles); }
    R.info.reset();
  }
}

export default () => new WorldLab();
