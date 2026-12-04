// SEA LAB (#dev=sealab): open ocean, island stand-ins, a stand-in hull riding the swell with a wake, sky + weather + fx.
// Keys: 1-9 fx at screen centre (Shift: second bank) · [ ] time of day · W weather · H hull sails/stops · C camera preset ·
// T time flows · B barrels · F fireball split · N damage numbers · Mouse drag orbit, wheel zoom · Pad: RS orbit, LB/RB time.
// URL: #dev=sealab&t=17.5&w=storm&cam=wake&hull=1
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { createSky, ENV, type Sky } from '../../gfx/sky';
import { createOcean, type Ocean } from '../../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../../gfx/weather';
import { fx, type FxName } from '../../gfx/fx';
import { toonMat, addOutline } from '../../gfx/toon';
import { el, clamp, damp, rnd } from '../../core/util';

export const MODE_ID = 'sealab';

const WEATHERS: WeatherKind[] = ['clear', 'breezy', 'rain', 'storm', 'fog'];
const FX_BANK1: FxName[] = ['splash_big', 'explosion', 'cannon_smoke', 'muzzle_flash', 'fire', 'wood_chips', 'coins', 'slash_arc', 'water_lance'];
const FX_BANK2: FxName[] = ['splash_small', 'sparks', 'impact', 'shockwave', 'heal_motes', 'rally_ring', 'feathers', 'leaves', 'bubbles'];
type CamPreset = { yaw: number; pitch: number; dist: number; fov: number; target?: 'hull' | 'free' };
const CAMS: Record<string, CamPreset> = {
  sail: { yaw: 2.4, pitch: 0.36, dist: 34, fov: 50 },
  wake: { yaw: 0.25, pitch: 0.5, dist: 30, fov: 50 },
  close: { yaw: 1.2, pitch: 0.22, dist: 14, fov: 45 },
  low: { yaw: 2.9, pitch: 0.06, dist: 22, fov: 55 },
  high: { yaw: 1.9, pitch: 0.95, dist: 70, fov: 50 },
  island: { yaw: -0.65, pitch: 0.28, dist: 60, fov: 50 },
  under: { yaw: 2.0, pitch: -0.18, dist: 10, fov: 60 },
};

function hullGeometry(L = 11, B = 4, D = 2.2) {
  // a lofted hull: stations along the length, each a rounded U section, pinched to a bow and a transom
  const st = 14, ring = 10, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= st; i++) {
    const u = i / st, z = (u - 0.5) * L;
    const bow = Math.pow(Math.max(0, (u - 0.55) / 0.45), 1.6), stern = Math.pow(Math.max(0, (0.12 - u) / 0.12), 2);
    const w = (B / 2) * (1 - bow * 0.97) * (1 - stern * 0.25);
    const sheer = D * 0.35 + bow * 0.7 + stern * 0.25;
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI;
      const x = -Math.cos(a) * w, y = -Math.sin(a) * D * (1 - bow * 0.35) * 0.9 + sheer * 0;
      pos.push(x, y + D * 0.45 + (j === 0 || j === ring ? sheer * 0.6 : 0), z);
    }
  }
  for (let i = 0; i < st; i++) for (let j = 0; j < ring; j++) {
    const a = i * (ring + 1) + j, b = a + ring + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function islandMesh(r: number, h: number, seed: number) {
  const pts: THREE.Vector2[] = [];
  const prof: [number, number][] = [[r * 1.6, -12], [r * 1.12, -2.2], [r * 1.0, 0], [r * 0.93, 0.7], [r * 0.86, 1.4], [r * 0.7, h * 0.45], [r * 0.45, h * 0.8], [r * 0.2, h], [0, h * 1.05]];
  for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 40);
  const p = g.attributes.position, col: number[] = [];
  const sand = new THREE.Color('#ecd49a'), grass = new THREE.Color('#5fae4a'), dark = new THREE.Color('#3f8a3c'), rock = new THREE.Color('#8a8178');
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 0.21 + seed) * Math.cos(z * 0.17 - seed) * 0.5 + 0.5;
    if (y < 1.0) c.copy(sand); else if (y > h * 0.8 && n > 0.6) c.copy(rock); else c.copy(n > 0.5 ? grass : dark);
    // wobble the outline a touch above the waterline only
    if (y > 0.5) { const a = Math.atan2(z, x), k = 1 + Math.sin(a * 5 + seed) * 0.04; p.setX(i, x * k); p.setZ(i, z * k); }
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toonMat(0xffffff, { vertexColors: true }));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

class SeaLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 5000);
  private root!: HTMLElement;
  private hud!: HTMLElement;
  private sky!: Sky;
  private ocean!: Ocean;
  private weather!: Weather;
  private built = false;
  private hull = new THREE.Group();
  private hullPose = { y: 0, pitch: 0, roll: 0, normal: new THREE.Vector3() };
  private heading = 0; private speed = 0; private moving = true; private sailT = 0;
  private yaw = 2.4; private pitch = 0.36; private dist = 34; private camName = 'sail';
  private wIdx = 0; private timeFlow = false;
  private barrels: THREE.Object3D[] = [];
  private dbgPlane: THREE.Mesh | null = null;
  private _v = new THREE.Vector3(); private _t = new THREE.Vector3();
  private drag = false; private lastX = 0; private lastY = 0;
  private onDown = (e: MouseEvent) => { this.drag = true; this.lastX = e.clientX; this.lastY = e.clientY; };
  private onUp = () => { this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag) return; this.yaw -= (e.clientX - this.lastX) * 0.005; this.pitch = clamp(this.pitch + (e.clientY - this.lastY) * 0.004, -0.4, 1.45); this.lastX = e.clientX; this.lastY = e.clientY; };

  private build() {
    this.built = true;
    this.sky = createSky(this.scene);
    this.ocean = createOcean(this.scene);
    this.weather = createWeather(this.scene, { sky: this.sky, ocean: this.ocean });
    // islands (stand-ins) and their footprint for the sea
    const isl = [{ x: 95, z: -40, r: 42, h: 22 }, { x: -80, z: 70, r: 20, h: 10 }, { x: 30, z: 120, r: 9, h: 2.2 }];
    for (const [i, s] of isl.entries()) { const m = islandMesh(s.r, s.h, i * 3.1); m.position.set(s.x, 0, s.z); this.scene.add(m); }
    this.ocean.setIslands(isl.map((s) => ({ x: s.x, z: s.z, r: s.r })));
    // a lighthouse on the big island
    const lh = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 12, 10), toonMat('#f2ede2')); tower.position.y = 6; lh.add(tower);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 2, 10), toonMat('#c8453a')); band.position.y = 7; lh.add(band);
    const top = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.4, 10), toonMat('#c8453a')); top.position.y = 13.6; lh.add(top);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), toonMat('#ffe9a0', { emissive: '#ffd060', emissiveIntensity: 2.5 })); lamp.position.y = 12.4; lh.add(lamp);
    lh.position.set(95, 18.5, -40); lh.traverse((o) => { (o as THREE.Mesh).castShadow = true; }); addOutline(lh, 0x1a1210, 0.01); this.scene.add(lh);
    // the stand-in hull: lofted wood, deck, mast, sail
    const wood = toonMat('#8a5a34'), deckM = toonMat('#c89a62'), cloth = toonMat('#f3e8cf'), trim = toonMat('#c9a24a');
    const body = new THREE.Mesh(hullGeometry(), wood); this.hull.add(body);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 9.4), deckM); deck.position.set(0, 1.55, -0.4); this.hull.add(deck);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.25, 0.25), trim); rail.position.set(0, 2.2, -4.9); this.hull.add(rail);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 11, 6), wood); mast.position.set(0, 7, 0.6); this.hull.add(mast);
    const sailG = new THREE.PlaneGeometry(5.2, 6.4, 6, 6); const sp = sailG.attributes.position;
    for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), y = sp.getY(i); sp.setZ(i, (1 - (x / 2.6) ** 2) * 0.8 * (0.6 + (y + 3.2) / 12)); }
    sailG.computeVertexNormals();
    const sail = new THREE.Mesh(sailG, toonMat('#f3e8cf', { side: THREE.DoubleSide })); sail.position.set(0, 7.2, 0.9); this.hull.add(sail);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), toonMat('#1e1a24', { side: THREE.DoubleSide })); flag.position.set(0.7, 12.4, 0.6); this.hull.add(flag);
    void cloth;
    this.hull.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    addOutline(this.hull, 0x1a1210, 0.012);
    this.scene.add(this.hull);
    // a few barrels bobbing about
    const bg = new THREE.CylinderGeometry(0.45, 0.45, 1.1, 10), bm = toonMat('#9a6a3a');
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(bg, bm); b.castShadow = true; b.rotation.z = Math.PI / 2;
      const g = new THREE.Group(); g.add(b); g.position.set(-14 + i * 5.2, 0, 12 + (i % 2) * 6);
      addOutline(g, 0x1a1210, 0.012);
      this.scene.add(g); this.ocean.float(g, { radius: 0.5, draft: 0.1 }); this.barrels.push(g);
    }
    // HUD
    this.root = el('div', 'sealab-root', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;font-family:monospace;color:#f2e6cf;';
    this.hud = el('div', '', this.root);
    this.hud.style.cssText = 'position:absolute;left:12px;top:10px;font:14px monospace;text-shadow:0 1px 0 #000,1px 0 0 #000;white-space:pre;opacity:.9';
  }

  enter(p: Record<string, string> = {}) {
    if (!this.built) this.build();
    this.root.style.display = '';
    engine.view(this.scene, this.camera);
    this.sky.setTime(p.t != null ? +p.t : 10.5);
    const w = (p.w as WeatherKind) || 'breezy';
    this.wIdx = Math.max(0, WEATHERS.indexOf(w));
    this.weather.set(WEATHERS[this.wIdx], 0);
    this.ocean.snapWeather();
    this.moving = p.hull !== '0';
    if (p.dbg === 'wake' && !this.dbgPlane) {
      this.dbgPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false }));
      this.dbgPlane.renderOrder = 999; this.dbgPlane.position.set(0.5, 0.22, -1); this.camera.add(this.dbgPlane); this.scene.add(this.camera);
    }
    this.timeFlow = p.flow === '1';
    this.setCam(p.cam || 'sail');
    if (p.fx) setTimeout(() => this.spawnFx(p.fx), 400);
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    (window as any).__sealab = this; (window as any).__engine = engine; (window as any).__fx = fx;
  }
  exit() {
    this.root.style.display = 'none';
    removeEventListener('mousedown', this.onDown); removeEventListener('mouseup', this.onUp); removeEventListener('mousemove', this.onMove);
  }
  setCam(name: string) {
    const c = CAMS[name] ?? CAMS.sail; this.camName = CAMS[name] ? name : 'sail';
    this.yaw = c.yaw; this.pitch = c.pitch; this.dist = c.dist; this.camera.fov = c.fov; this.camera.updateProjectionMatrix();
  }
  /** spawn an fx by name at the screen centre (on the water) */
  spawnFx(name: string) {
    const p = this.screenCenter();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const deck = this.hull.position.clone().add(new THREE.Vector3(0, 3, 0));
    if (name === 'fireball') { const from = this.hull.position.clone().add(new THREE.Vector3(0, 6, 0)); fx.fireballSplit(from, p, (q) => { fx.damageNumber(q.clone().setY(q.y + 2), 30 + Math.round(Math.random() * 40), 'dmg'); }); return; }
    if (name === 'numbers') { const kinds = ['dmg', 'crit', 'heal', 'gold', 'block', 'miss'] as const; kinds.forEach((k, i) => setTimeout(() => fx.damageNumber(p.clone().add(right.clone().multiplyScalar((i - 2.5) * 2.2)).setY(p.y + 2), k === 'crit' ? 248 : k === 'gold' ? 50 : 37 + i * 11, k), i * 120)); return; }
    const n = name as FxName;
    if (n === 'water_lance') { fx.play(n, deck, { to: p }); return; }
    if (n === 'fire' || n === 'embers' || n === 'smoke' || n === 'bubbles') { fx.play(n, p.clone().setY(p.y + 0.3), { duration: 4 }); return; }
    const up = n === 'slash_arc' || n === 'impact' || n === 'sparks' || n === 'muzzle_flash' || n === 'flash' || n === 'feathers' || n === 'leaves' || n === 'coins' || n === 'wood_chips' || n === 'heal_motes' ? 1.6 : n === 'explosion' ? 1.2 : 0;
    fx.play(n, p.clone().setY(p.y + up), { scale: 1, dir: right });
  }
  private screenCenter() {
    // ray from the screen centre onto the sea (or the hull if near)
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = d.y < -0.01 ? (this.ocean.level - o.y) / d.y : 40;
    t = Math.min(t, 120);
    const p = o.clone().addScaledVector(d, t);
    p.y = this.ocean.heightAt(p.x, p.z);
    return p;
  }

  update(dt: number, realDt: number) {
    // ---- input
    if (input.key('BracketRight') || input.pressed('tabR')) this.sky.setTime(this.sky.time + 1);
    if (input.key('BracketLeft') || input.pressed('tabL')) this.sky.setTime(this.sky.time - 1);
    if (input.key('KeyW')) { this.wIdx = (this.wIdx + 1) % WEATHERS.length; this.weather.set(WEATHERS[this.wIdx], 4); }
    if (input.key('KeyH')) this.moving = !this.moving;
    if (input.key('KeyT')) this.timeFlow = !this.timeFlow;
    if (input.key('KeyC')) { const ks = Object.keys(CAMS); this.setCam(ks[(ks.indexOf(this.camName) + 1) % ks.length]); }
    if (input.key('KeyF')) this.spawnFx('fireball');
    if (input.key('KeyN')) this.spawnFx('numbers');
    if (input.key('KeyB')) for (const b of this.barrels) { b.position.y += 6; }
    const shift = input.down('block');
    for (let i = 1; i <= 9; i++) if (input.key('Digit' + i)) this.spawnFx((shift ? FX_BANK2 : FX_BANK1)[i - 1]);
    const look = input.axis2('look');
    this.yaw -= look.x * realDt * 2; this.pitch = clamp(this.pitch + look.y * realDt * 1.5, -0.4, 1.45);
    if (input.mouse.wheel) this.dist = clamp(this.dist * (1 + input.mouse.wheel * 0.1), 6, 200);
    this.sky.timeSpeed = this.timeFlow ? 0.25 : 0;
    // ---- the hull: sails a slow circle, rides the swell, leaves a wake
    this.sailT += dt;
    const targetSpeed = this.moving ? 9 : 0;
    this.speed = damp(this.speed, targetSpeed, 0.6, dt);
    this.heading += dt * 0.08 * (this.speed / 9);
    const fwd = this._v.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.hull.position.x += fwd.x * this.speed * dt; this.hull.position.z += fwd.z * this.speed * dt;
    this.ocean.hullPose(this.hull.position.x, this.hull.position.z, this.heading, 11, 4, this.hullPose);
    this.hull.position.y = damp(this.hull.position.y, this.hullPose.y - 0.6, 6, dt);
    this.hull.rotation.set(0, 0, 0);
    this.hull.rotateY(this.heading);
    this.hull.rotateX(-damp(-this.hull.userData.p || 0, this.hullPose.pitch, 5, dt)); this.hull.userData.p = -this.hullPose.pitch;
    this.hull.rotateZ(this.hullPose.roll * 0.9 + Math.sin(this.sailT * 0.7) * 0.02);
    this.ocean.addWake(this.hull.position, fwd, 4, this.speed / 12, 11);
    // ---- camera orbit round the hull
    const tg = this._t.copy(this.hull.position).setY(this.camName === 'under' ? -2 : this.hull.position.y + 3);
    if (this.camName === 'island') tg.set(70, 4, -20);
    const cp = Math.cos(this.pitch), r = this.dist;
    this.camera.position.set(tg.x + Math.sin(this.yaw + this.heading * (this.camName === 'island' ? 0 : 1)) * cp * r, tg.y + Math.sin(this.pitch) * r, tg.z + Math.cos(this.yaw + this.heading * (this.camName === 'island' ? 0 : 1)) * cp * r);
    if (this.camName !== 'under') this.camera.position.y = Math.max(this.camera.position.y, this.ocean.heightAt(this.camera.position.x, this.camera.position.z) + 0.6);
    this.camera.lookAt(tg);
    this.sky.setFocus(this.hull.position, 36);
    // ---- the world
    this.weather.update(dt, this.camera);
    this.sky.update(dt, this.camera);
    this.ocean.update(dt, this.camera);
    fx.update(dt, this.camera);
    if (this.dbgPlane) { const m = this.dbgPlane.material as THREE.MeshBasicMaterial; const t = (this.ocean as any).wake.texture; if (m.map !== t) { m.map = t; m.needsUpdate = true; } }
    if (rnd.next() < dt * 0.5 && this.speed > 3) {
      const bow = this.hull.position.clone().addScaledVector(fwd, 5.5); bow.y = this.ocean.heightAt(bow.x, bow.z) + 0.3;
      fx.play('spray', bow, { dir: fwd, scale: 0.8 });
    }
    this.hud.textContent = `SEA LAB  ${this.sky.time.toFixed(1)}h  ${WEATHERS[this.wIdx]}  cam:${this.camName}  fps:${engine.fps.toFixed(0)}\n` +
      `[ ] time  W weather  H hull  C camera  T flow  1-9 fx (Shift: bank 2)  F fireball  N numbers  B drop barrels` + (ENV.underwater ? '\nUNDERWATER' : '');
  }
}

export default () => new SeaLab();
