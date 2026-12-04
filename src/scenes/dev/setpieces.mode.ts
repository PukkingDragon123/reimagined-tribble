// Dev stage for SETPIECES: one set piece at a time on a sand-and-rock islet in the real sea and sky (GFX-SEA),
// orbit camera, day/night. #dev=setpieces&piece=lighthouse  (standalone: /src/gfx/setpieces/lab.html#piece=lighthouse)
//   extra: &night=1  &time=16.5  &cam=yaw,pitch,dist[,tx,ty,tz]  &spin=0  &lod=0|1|auto  &sea=0  &o={"h":15} (piece options)
// KBM: LMB drag orbit, RMB drag pan, wheel zoom, Q/E or arrows prev/next piece, Space/C day-night, L lod, T turntable.
// Pad: RS orbit, LS pan, LT/RT zoom, LB/RB prev/next, Y day-night, X lod.
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { el, damp } from '../../core/util';
import { WORLD } from '../../gfx/props/worldmat';
import { createSky, type Sky } from '../../gfx/sky';
import { createOcean, type Ocean } from '../../gfx/ocean';
import { model, type ModelName } from '../../gfx/models';
import { setpiece, preloadSetpieces, SETPIECES, SETPIECE_NAMES, type SetpieceDef } from '../../gfx/setpieces';
import { spMat, texturesReady } from '../../gfx/setpieces/mats';
import { lathe, noise3, fbm3, Geo, bakeAO } from '../../gfx/setpieces/geo';
import { loadGlb, glbNode, glbNodeNames } from '../../gfx/setpieces/glb';

export const MODE_ID = 'setpieces';

class SetpiecesLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 4000);
  root!: HTMLElement; label!: HTMLElement; help!: HTMLElement;
  sky!: Sky; ocean: Ocean | null = null;
  stage = new THREE.Group(); subject = new THREE.Group(); piece: THREE.Group | null = null;
  idx = 0; lod: 0 | 1 | 'auto' = 0; params: Record<string, string> = {};
  hours = 16.2; night = 0; nightT = 0; spin = true;
  yaw = 0.6; pitch = 0.22; dist = 30; target = new THREE.Vector3(0, 6, 0);
  yawT = 0.6; pitchT = 0.22; distT = 30; targetT = new THREE.Vector3(0, 6, 0);
  private drag: 0 | 1 | 2 = 0; private last = { x: 0, y: 0 }; private busy = false; ready = false;
  private onDown = (e: MouseEvent) => { this.drag = e.button === 2 ? 2 : 1; this.last = { x: e.clientX, y: e.clientY }; this.spin = false; };
  private onUp = () => { this.drag = 0; };
  private onCtx = (e: Event) => e.preventDefault();
  private onMove = (e: MouseEvent) => {
    if (!this.drag) return; const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y; this.last = { x: e.clientX, y: e.clientY };
    if (this.drag === 1) { this.yawT -= dx * 0.006; this.pitchT = Math.max(-0.25, Math.min(1.45, this.pitchT + dy * 0.004)); }
    else this.pan(-dx * this.dist * 0.0015, -dy * this.dist * 0.0015);
  };
  pan(x: number, z: number) { const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.targetT.addScaledVector(r, x).addScaledVector(f, z); }

  async enter(p: Record<string, string> = {}) {
    this.params = p; this.scene.clear(); this.scene.add(this.stage, this.subject);
    this.root = el('div', 'setpieces-lab', document.getElementById('ui')!);
    this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:20;';
    this.label = el('div', '', this.root);
    this.label.style.cssText = 'position:absolute;left:18px;top:14px;font-family:var(--font-title, serif);font-size:24px;color:#f4e9d2;text-shadow:0 2px 0 #000,0 0 8px #000;';
    this.help = el('div', '', this.root);
    this.help.style.cssText = 'position:absolute;left:18px;bottom:14px;font-family:var(--font-pixel, monospace);font-size:16px;color:#e8dcc4;text-shadow:0 2px 0 #000,0 0 6px #000;white-space:pre;opacity:0.85;';
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove); addEventListener('contextmenu', this.onCtx);
    if (p.night === '1') this.night = this.nightT = 1;
    if (p.time) this.hours = +p.time;
    if (p.spin === '0') this.spin = false;
    if (p.lod) this.lod = p.lod === 'auto' ? 'auto' : (+p.lod as 0 | 1);
    this.sky = createSky(this.scene, { shadows: true, fog: true, time: this.night > 0.5 ? 22 : this.hours, environment: true });
    if (p.sea !== '0') this.ocean = createOcean(this.scene);
    (window as unknown as { __setpieces: unknown }).__setpieces = this;
    const cam = () => { if (p.cam) { const [y, pi, d, tx, ty, tz] = p.cam.split(',').map(Number); this.yaw = this.yawT = y; this.pitch = this.pitchT = pi; this.dist = this.distT = d; if (tx != null && !isNaN(tx)) { this.target.set(tx, ty, tz); this.targetT.copy(this.target); } } };
    if (p.glb) { await this.glbSheet(p.glb, p.nodes ? p.nodes.split(',') : null); cam(); await texturesReady(); (window as unknown as { __setpieces: unknown }).__setpieces = this; this.ready = true; return; }
    const name = p.piece && p.piece in SETPIECES ? p.piece : SETPIECE_NAMES[0];
    this.idx = SETPIECE_NAMES.indexOf(name as never);
    await this.show(name, true);
    cam();
    (window as unknown as { __setpieces: unknown }).__setpieces = this;
  }

  /** the islet the piece stands on (rebuilt per stage kind) */
  buildStage(def: SetpieceDef) {
    this.stage.clear();
    const kind = def.stage ?? 'land'; const R = Math.max(def.size[0], def.size[1]) * 0.75 + 7;
    const top = kind === 'land' ? 1.2 : 1.1; const cx = 0, cz = kind === 'shore' ? -(R + 1.2) : 0;
    const sand = spMat({ set: 'sand', tri: true, m: 2.6, tint: '#fff4e2', gain: 1.55, macro: 0.3, macroScale: 0.06, wet: { y: 0.1, h: 0.7, amt: 0.8 }, under: { set: 'pitted', m: 3.5, reveal: 0.06, sharp: 0.25, scale: 0.18, tint: '#e0d2bc' }, moss: { amt: 0.35, up: 0.9, tint: '#b8b47a', scale: 0.25, cavity: 0 } });
    const prof: number[][] = [];
    const steps = 26;
    for (let i = steps; i >= 0; i--) { const t = i / steps; const r = t * (R + 18); const y = r < R ? top - Math.pow(r / R, 6) * 0.5 : top - 0.5 - (r - R) * 0.32; prof.push([Math.max(0.01, r), Math.max(-7, y)]); }
    const g = lathe(prof, 96, { disp: (a, y, r) => (r > R * 0.7 ? fbm3(Math.sin(a) * 2.2, y * 0.3, Math.cos(a) * 2.2, 3, 4) * 2.4 : 0) });
    // vertical displacement for an uneven top
    const P = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); const r = Math.hypot(x, z); P.setY(i, P.getY(i) + (noise3(x * 0.12, 0, z * 0.12, 7) - 0.5) * 0.5 * Math.min(1, r / (R * 0.5)) * (r < R * 0.45 ? 0 : 1)); }
    g.computeVertexNormals();
    const G = new Geo(); G.add(g, null, [1, 1, 0, 0]); const geo = G.geometry();
    bakeAO([{ geo }], { cell: 0.5, dist: 3, rays: 12 });
    const m = new THREE.Mesh(geo, sand); m.receiveShadow = true; m.position.set(cx, 0, cz); this.stage.add(m);
    // rocks round the shore
    const rocks: ModelName[] = ['rock_a', 'rock_b', 'rock_c', 'rock_d', 'rock_e', 'rock_f'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.2; const r = R + 1.5 + Math.sin(i * 3.1) * 2.5;
      if (kind === 'shore' && Math.cos(a) > 0.2) continue;
      const rk = model(rocks[i % rocks.length], { scale: 1.1 + (i % 3) * 0.45 }); rk.position.set(cx + Math.sin(a) * r, -0.6 - (i % 2) * 0.4, cz + Math.cos(a) * r); rk.rotation.y = i * 2.1; this.stage.add(rk);
    }
    this.ocean?.setIslands([{ x: cx, z: cz, r: R + 2, shelf: 16 }]);
    return { y: kind === 'land' ? top : 0, R };
  }

  async show(name: string, first = false) {
    if (this.busy) return; this.busy = true; this.ready = false;
    const def = (SETPIECES as Record<string, SetpieceDef>)[name];
    try {
      await preloadSetpieces([name]);
      const st = this.buildStage(def); await texturesReady();
      this.subject.clear();
      let o: Record<string, unknown> = {};
      if (this.params.o) { try { o = JSON.parse(decodeURIComponent(this.params.o)); } catch { /* ignore */ } }
      const t0 = performance.now();
      const g = setpiece(name, { ...o, lod: this.lod, lights: true, seed: +(this.params.seed ?? 3) });
      await g.userData.ready;
      const ms = performance.now() - t0;
      g.position.y = st.y; this.subject.add(g); this.piece = g;
      const H = def.h, S = Math.max(def.size[0], def.size[1]);
      if (first || true) {
        this.targetT.set(0, st.y + H * 0.42, 0); this.distT = Math.max(H * 1.75, S * 1.6) + 4;
        if (first) { this.target.copy(this.targetT); this.dist = this.distT; }
      }
      this.sky.setFocus(new THREE.Vector3(0, st.y, 0), Math.max(H, S) * 0.75 + 4);
      const u = g.userData;
      this.label.textContent = `${name}`;
      this.help.textContent = `${def.desc}\ntris ${u.tris ?? '?'}${u.tris1 ? ' / lod1 ' + u.tris1 : ''}   build ${(u.buildMs ?? ms).toFixed(0)} ms   lod ${this.lod}   anchors: ${Object.keys(u.points ?? {}).join(' ')}\n` +
        `${input.device === 'pad' ? 'LB/RB piece  RS orbit  LS pan  LT/RT zoom  Y night  X lod' : 'Q/E piece  LMB orbit  RMB pan  wheel zoom  Space night  L lod  T turntable'}`;
    } catch (e) { console.error(e); this.label.textContent = 'ERROR ' + name + ': ' + e; }
    this.busy = false; this.ready = true;
  }
  /** every node of a setpieces GLB in a row (dev: judge sources) */
  async glbSheet(file: string, only: string[] | null = null) {
    await loadGlb(file); let x = 0; const g = new THREE.Group();
    for (const n of glbNodeNames(file)) {
      if (only && !only.includes(n)) continue;
      const node = glbNode(file, n)!; const c = node.box.getCenter(new THREE.Vector3()); const sz = node.box.getSize(new THREE.Vector3());
      for (const part of node.parts) {
        const m = new THREE.Mesh(part.geo, spMat({ maps: part.maps, uvScale: 1, macro: 0 })); m.position.set(x + sz.x / 2 - c.x, -node.box.min.y, -c.z); m.castShadow = m.receiveShadow = true; g.add(m);
      }
      x += sz.x + 1.5;
    }
    g.position.set(-x / 2, 1.2, 0); this.subject.add(g); this.buildStage({ desc: '', size: [x, 10], h: 5, anchors: [], build: () => {} });
    this.label.textContent = file + '.glb  ' + glbNodeNames(file).join(' ');
    this.targetT.set(0, 3, 0); this.target.copy(this.targetT); this.dist = this.distT = x * 0.7;
  }
  step(d: number) { this.idx = (this.idx + d + SETPIECE_NAMES.length) % SETPIECE_NAMES.length; void this.show(SETPIECE_NAMES[this.idx]); }

  exit() {
    this.ocean?.dispose(); this.ocean = null; this.sky?.dispose();
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove); removeEventListener('contextmenu', this.onCtx);
    this.root?.remove();
  }

  update(dt: number, realDt: number) {
    if (input.pressed('tabR') || input.key('ArrowRight')) this.step(1);
    if (input.pressed('tabL') || input.key('ArrowLeft')) this.step(-1);
    if (input.key('Space') || input.pressed('companion')) this.nightT = this.nightT > 0.5 ? 0 : 1;
    if (input.key('KeyL') || (input.device === 'pad' && input.pressed('interact'))) { this.lod = this.lod === 0 ? 1 : this.lod === 1 ? 'auto' : 0; void this.show(SETPIECE_NAMES[this.idx]); }
    if (input.key('KeyT')) this.spin = !this.spin;
    const look = input.axis2('look'); const mv = input.axis2('move');
    if (Math.abs(look.x) + Math.abs(look.y) > 0) { this.yawT -= look.x * realDt * 1.8; this.pitchT = Math.max(-0.25, Math.min(1.45, this.pitchT + look.y * realDt * 1.2)); this.spin = false; }
    if (input.device === 'pad' && Math.abs(mv.x) + Math.abs(mv.y) > 0) this.pan(mv.x * this.dist * realDt, mv.y * this.dist * realDt);
    const zoom = input.mouse.wheel + (input.trigger(7) - input.trigger(6)) * realDt * 8;
    if (zoom) this.distT = Math.max(2, Math.min(600, this.distT * Math.pow(1.12, zoom)));
    if (this.spin) this.yawT += realDt * 0.1;
    this.yaw = damp(this.yaw, this.yawT, 8, realDt); this.pitch = damp(this.pitch, this.pitchT, 8, realDt); this.dist = damp(this.dist, this.distT, 8, realDt);
    this.target.lerp(this.targetT, 1 - Math.exp(-8 * realDt));
    const cp = Math.cos(this.pitch);
    this.camera.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * cp * this.dist);
    if (this.ocean) this.camera.position.y = Math.max(this.camera.position.y, this.ocean.heightAt(this.camera.position.x, this.camera.position.z) + 0.6);
    this.camera.lookAt(this.target);
    this.night = damp(this.night, this.nightT, 3, realDt);
    this.sky.setTime(this.night > 0.5 ? 22.5 : this.hours);
    this.sky.update(dt, this.camera); this.ocean?.update(dt, this.camera);
    WORLD.lamps.value = 1 - this.sky.look.day;
    this.piece?.userData.tick?.(dt, this.night);
    // night lights follow the lamps (islands do this through their light budget)
    this.piece?.traverse((c) => { const l = c as THREE.PointLight; if (l.isPointLight && l.userData.night) { l.userData.base ??= l.intensity; l.intensity = l.userData.base * WORLD.lamps.value; l.visible = WORLD.lamps.value > 0.02; } });
    void engine;
  }
}

export default () => new SetpiecesLab();
