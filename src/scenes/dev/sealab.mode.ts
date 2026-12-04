// SEA LAB (#dev=sealab): the open sea round Mercy Rock (real island kit), a stand-in sloop riding the swell with a wake,
// floating props, sky + weather + fx.
// Keys: 1-9 fx at screen centre (Shift: second bank) · [ ] time of day · W weather · H hull sails/stops · C camera preset ·
// T time flows · B drop the floaters · F fireball split · N damage numbers · R reflections · Mouse drag orbit, wheel zoom ·
// Pad: RS orbit, LB/RB time.
// URL: #dev=sealab&t=17.5&w=storm&cam=wake&hull=1
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { createSky, ENV, type Sky } from '../../gfx/sky';
import { createOcean, type Ocean } from '../../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../../gfx/weather';
import { fx, type FxName } from '../../gfx/fx';
import { buildIsland, islandSea, type IslandModel } from '../../gfx/island';
import { prop } from '../../gfx/props';
import { ISLAND } from '../../data/islands';
import { el, clamp, damp, rnd } from '../../core/util';

export const MODE_ID = 'sealab';

const WEATHERS: WeatherKind[] = ['clear', 'breezy', 'rain', 'storm', 'fog'];
const FX_BANK1: FxName[] = ['splash_big', 'explosion', 'cannon_smoke', 'muzzle_flash', 'fire', 'wood_chips', 'coins', 'slash_arc', 'water_lance'];
const FX_BANK2: FxName[] = ['splash_small', 'sparks', 'impact', 'shockwave', 'heal_motes', 'rally_ring', 'feathers', 'leaves', 'bubbles'];
type CamPreset = { yaw: number; pitch: number; dist: number; fov: number };
const CAMS: Record<string, CamPreset> = {
  sail: { yaw: 2.4, pitch: 0.3, dist: 30, fov: 50 },
  wake: { yaw: 0.35, pitch: 0.42, dist: 30, fov: 50 },
  close: { yaw: 1.25, pitch: 0.16, dist: 13, fov: 45 },
  low: { yaw: 2.9, pitch: 0.05, dist: 22, fov: 55 },
  high: { yaw: 1.9, pitch: 0.9, dist: 70, fov: 50 },
  island: { yaw: -0.65, pitch: 0.22, dist: 75, fov: 50 },
  shore: { yaw: 0.4, pitch: 0.2, dist: 26, fov: 50 },
  under: { yaw: 2.0, pitch: -0.18, dist: 10, fov: 60 },
  /** open water beside the sloop, for effects (see spawnFx / window.__fx) */
  fx: { yaw: -2.214, pitch: 0.1, dist: 24, fov: 50 },
};

// ------------------------------------------------------------------------------------------------ PBR set (Poly Haven, public/models/tex)
const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function tex(file: string, srgb: boolean) {
  let t = texCache.get(file);
  if (!t) {
    t = texLoader.load((import.meta.env?.BASE_URL ?? '/') + 'models/tex/' + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texCache.set(file, t);
  }
  return t;
}
/** albedo + normal + AO/rough/metal (arm) from a Poly Haven set */
function pbr(set: string, o: { color?: THREE.ColorRepresentation; normal?: number; side?: THREE.Side } = {}) {
  const arm = tex(set + '_arm.jpg', false);
  return new THREE.MeshStandardMaterial({
    map: tex(set + '_diff.jpg', true), normalMap: tex(set + '_nor.jpg', false), normalScale: new THREE.Vector2(o.normal ?? 1, o.normal ?? 1),
    aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1, color: o.color ?? 0xffffff, side: o.side ?? THREE.FrontSide,
  });
}

// ------------------------------------------------------------------------------------------------ stand-in sloop (lofted)
interface HullShape { L: number; B: number; D: number }
/** half beam, keel depth and sheer height along the hull (u 0 stern .. 1 bow) */
function station(u: number, s: HullShape) {
  const w = (s.B / 2) * (u < 0.5 ? 0.8 + 0.2 * Math.sin((u / 0.5) * Math.PI * 0.5) : Math.pow(Math.max(0, Math.cos(((u - 0.5) / 0.5) * Math.PI * 0.5)), 0.72));
  const sheer = 1.05 + 0.55 * Math.pow((u - 0.45) * 1.8, 2);
  const keel = s.D * (u > 0.82 ? 1 - Math.pow((u - 0.82) / 0.18, 2) * 0.55 : u < 0.08 ? 0.82 + (u / 0.08) * 0.18 : 1);
  return { w, sheer, keel };
}
/** the hull skin: per station a rounded section keel -> sheer, both sides; planks run fore and aft (UV u = length) */
function hullSkin(s: HullShape, st = 30, ring = 12) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let side = -1; side <= 1; side += 2) {
    const base = pos.length / 3;
    for (let i = 0; i <= st; i++) {
      const u = i / st, z = (u - 0.5) * s.L, S = station(u, s);
      let arc = 0, px = 0, py = S.sheer - S.keel;
      for (let j = 0; j <= ring; j++) {
        const a = (j / ring) * Math.PI * 0.5;
        const x = S.w * Math.pow(Math.sin(a), 0.75) * side;
        const y = S.sheer - S.keel * Math.pow(Math.cos(a), 1.35);
        if (j > 0) arc += Math.hypot(x - px, y - py);
        px = x; py = y;
        pos.push(x, y, z); uv.push(arc / 2.2, z / 2.2);   // weathered_planks run along v: fore and aft
      }
    }
    for (let i = 0; i < st; i++) for (let j = 0; j < ring; j++) {
      const a = base + i * (ring + 1) + j, b = a + ring + 1;
      if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** deck: planking between the sheers, a little under them, with a slight camber */
function hullDeck(s: HullShape, st = 30) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= st; i++) {
    const u = i / st, z = (u - 0.5) * s.L, S = station(u, s), y = S.sheer - 0.16 - 0.08 * Math.pow(u, 3);
    const w = S.w * 0.97;
    pos.push(-w, y, z, 0, y + 0.06, z, w, y, z);
    uv.push(z / 2, -w / 2, z / 2, 0, z / 2, w / 2);   // deck planks (along u) run fore and aft
  }
  for (let i = 0; i < st; i++) { const a = i * 3, b = a + 3; idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** transom: the flat stern board closing the section at u = 0 */
function hullTransom(s: HullShape, ring = 12) {
  const S = station(0, s), shape = new THREE.Shape();
  shape.moveTo(0, S.sheer - S.keel);
  for (let j = 1; j <= ring; j++) { const a = (j / ring) * Math.PI * 0.5; shape.lineTo(-S.w * Math.pow(Math.sin(a), 0.75), S.sheer - S.keel * Math.pow(Math.cos(a), 1.35)); }
  for (let j = ring; j >= 1; j--) { const a = (j / ring) * Math.PI * 0.5; shape.lineTo(S.w * Math.pow(Math.sin(a), 0.75), S.sheer - S.keel * Math.pow(Math.cos(a), 1.35)); }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -s.L / 2 - 0.08);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 2.2, p.getY(i) / 2.2);
  return g;
}
/** gunwale: a capping rail swept along each sheer */
function hullRail(s: HullShape, side: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) { const u = 0.01 + (i / 24) * 0.97, S = station(u, s); pts.push(new THREE.Vector3(S.w * side * 1.01, S.sheer + 0.05, (u - 0.5) * s.L)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.075, 6, false);
}
/** a lathed spar: tapered, with iron bands near both ends */
function spar(len: number, r0: number, r1: number) {
  const pts: THREE.Vector2[] = [];
  const N = 14;
  for (let i = 0; i <= N; i++) { const t = i / N, r = r0 + (r1 - r0) * t; const band = (i === 2 || i === N - 2) ? 1.12 : 1; pts.push(new THREE.Vector2(r * band, t * len)); }
  pts.push(new THREE.Vector2(0.001, len + 0.04));
  return new THREE.LatheGeometry(pts, 10);
}
/** sailcloth: warm canvas with weave, vertical seams, a stitched patch and grime toward the foot (1024^2) */
function canvasTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const weave = (Math.sin(x * 1.9) * Math.sin(y * 1.9) * 0.5 + 0.5) * 0.06;
    const n = rnd.next() * 0.05;
    const grime = Math.max(0, Math.sin(x * 0.006 + 1.3) * Math.sin(y * 0.009 + 0.4)) * 0.08 + (y > S * 0.82 ? (y - S * 0.82) / (S * 0.18) * 0.12 : 0);
    const seam = (x % 128) < 3 ? 0.1 : 0;
    const k = 1 - weave - n - grime - seam;
    const i = (y * S + x) * 4;
    d[i] = 236 * k; d[i + 1] = 224 * k; d[i + 2] = 196 * k; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // a sun-bleached repair patch, a touch warmer than the cloth, with a stitched hem
  g.save(); g.translate(640, 400); g.rotate(0.05);
  g.fillStyle = 'rgba(205,180,140,0.16)'; g.fillRect(0, 0, 150, 118);
  g.strokeStyle = 'rgba(120,96,70,0.32)'; g.setLineDash([5, 6]); g.lineWidth = 2; g.strokeRect(5, 5, 140, 108);
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function sailGeometry(w: number, h: number) {
  const g = new THREE.PlaneGeometry(w, h, 14, 16), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), y = (p.getY(i) + h / 2) / h;
    // billow: full in the middle, flat at the luff and the leech; the head narrows a touch
    p.setZ(i, (1 - x * x) * 0.75 * (0.55 + 0.45 * Math.sin(y * Math.PI)));
    p.setX(i, p.getX(i) * (1 - y * 0.18));
  }
  g.computeVertexNormals();
  return g;
}
/** masthead pennant: long, tapering, swallow-tailed, a little wave in it; hoist at x = 0, flies along +x */
function pennantGeometry(L: number, h: number) {
  const g = new THREE.PlaneGeometry(L, h, 18, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getX(i) + L / 2) / L, y = p.getY(i);
    p.setY(i, y * (1 - t * 0.68));
    if (Math.abs(y) < 1e-4 && t > 0.999) p.setX(i, p.getX(i) - L * 0.14);
    p.setZ(i, Math.sin(t * Math.PI * 2.2) * 0.09 * t);
  }
  g.translate(L / 2, 0, 0); g.computeVertexNormals();
  return g;
}
function buildSloop() {
  const s: HullShape = { L: 11, B: 3.8, D: 2.1 };
  const g = new THREE.Group(); g.name = 'standin-sloop';
  const planks = pbr('weathered_planks'), deck = pbr('wood_floor_deck'), dark = pbr('dark_wood'), rough = pbr('rough_wood');
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); return mesh; };
  add(hullSkin(s), planks);
  add(hullDeck(s), deck);
  add(hullTransom(s), dark);
  add(hullRail(s, 1), dark); add(hullRail(s, -1), dark);
  const mast = add(spar(10, 0.2, 0.11), rough); mast.position.set(0, 1.0, 1.2);
  const boom = add(spar(5.2, 0.1, 0.075), rough); boom.rotation.x = -Math.PI / 2; boom.position.set(0, 2.6, 1.15);
  const canvas = canvasTexture();
  const cloth = new THREE.MeshStandardMaterial({ map: canvas, roughness: 0.92, side: THREE.DoubleSide });
  const sail = add(sailGeometry(4.8, 7.4), cloth); sail.rotation.y = Math.PI / 2; sail.position.set(0.05, 6.4, -1.3);
  const pennant = add(pennantGeometry(2.2, 0.42), new THREE.MeshStandardMaterial({ map: canvas, color: '#8a2a22', roughness: 0.9, side: THREE.DoubleSide }));
  pennant.rotation.y = Math.PI / 2; pennant.position.set(0, 10.75, 1.2);
  return g;
}

// ------------------------------------------------------------------------------------------------ the lab
class SeaLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 6000);
  private root!: HTMLElement;
  private hud!: HTMLElement;
  private sky!: Sky;
  private ocean!: Ocean;
  private weather!: Weather;
  private islands: IslandModel[] = [];
  private built = false;
  private hull = new THREE.Group();
  private hullPose = { y: 0, pitch: 0, roll: 0, normal: new THREE.Vector3() };
  private heading = 2.2; private speed = 0; private moving = true; private sailT = 0;
  private yaw = 2.4; private pitch = 0.3; private dist = 30; private camName = 'sail';
  private wIdx = 0; private timeFlow = false;
  private floats: THREE.Object3D[] = [];
  private _v = new THREE.Vector3(); private _t = new THREE.Vector3(); private _f = new THREE.Vector3();
  private drag = false; private lastX = 0; private lastY = 0;
  private onDown = (e: MouseEvent) => { this.drag = true; this.lastX = e.clientX; this.lastY = e.clientY; };
  private onUp = () => { this.drag = false; };
  private onMove = (e: MouseEvent) => { if (!this.drag) return; this.yaw -= (e.clientX - this.lastX) * 0.005; this.pitch = clamp(this.pitch + (e.clientY - this.lastY) * 0.004, -0.4, 1.45); this.lastX = e.clientX; this.lastY = e.clientY; };

  private build() {
    this.built = true;
    this.sky = createSky(this.scene);
    this.ocean = createOcean(this.scene);
    this.weather = createWeather(this.scene, { sky: this.sky, ocean: this.ocean });
    // Mercy Rock (walkable detail) and two far islets for the horizon, all from the island kit
    const defs = [{ id: 'mercy_rock', detail: 'near' as const }, { id: 'gull_spit', detail: 'far' as const }, { id: 'wreck_reef', detail: 'far' as const }];
    for (const d of defs) {
      const def = ISLAND[d.id]; if (!def) continue;
      try { const m = buildIsland(def, { detail: d.detail }); m.group.position.set(def.x, 0, def.z); this.scene.add(m.group); this.islands.push(m); }
      catch (e) { console.warn('sealab: island', d.id, e); }
    }
    this.ocean.setIslands(defs.filter((d) => ISLAND[d.id]).map((d) => islandSea(ISLAND[d.id])));
    // the stand-in sloop
    this.hull = buildSloop();
    this.hull.position.set(70, 0, 40);
    this.scene.add(this.hull);
    // flotsam: real props bobbing about
    const kinds = ['barrel', 'barrel', 'crate', 'barrel', 'crate', 'barrel'];
    kinds.forEach((k, i) => {
      let o: THREE.Object3D;
      try { o = prop(k, { ink: false, seed: i + 1 }); } catch { return; }
      o.traverse((m) => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
      o.position.set(58 + (i % 3) * 5.5, 0, 30 + Math.floor(i / 3) * 7 + (i % 2) * 2);
      this.scene.add(o); this.ocean.float(o, { radius: 0.45, draft: 0.25 }); this.floats.push(o);
    });
    // HUD
    this.root = el('div', 'sealab-root', document.getElementById('ui')!);
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;color:#f2e6cf;';
    this.hud = el('div', '', this.root);
    this.hud.style.cssText = 'position:absolute;left:12px;top:10px;font:16px var(--font-mono, monospace);text-shadow:0 1px 0 #000,1px 0 0 #000;white-space:pre;opacity:.85';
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
    this.speed = this.moving ? 8 : 0;
    if (p.refl === '0') this.ocean.reflections = false;
    if (p.dbg) this.ocean.debug = +p.dbg;
    if (p.hud === '0') this.hud.style.display = 'none';
    this.timeFlow = p.flow === '1';
    this.setCam(p.cam || 'sail');
    if (p.fx) setTimeout(() => this.spawnFx(p.fx), 400);
    addEventListener('mousedown', this.onDown); addEventListener('mouseup', this.onUp); addEventListener('mousemove', this.onMove);
    const w2 = window as unknown as Record<string, unknown>;
    w2.__sealab = this; w2.__engine = engine; w2.__fx = fx;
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
    // ray from the screen centre onto the sea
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
    if (input.key('KeyR')) this.ocean.reflections = !this.ocean.reflections;
    if (input.key('KeyC')) { const ks = Object.keys(CAMS); this.setCam(ks[(ks.indexOf(this.camName) + 1) % ks.length]); }
    if (input.key('KeyF')) this.spawnFx('fireball');
    if (input.key('KeyN')) this.spawnFx('numbers');
    if (input.key('KeyB')) for (const b of this.floats) b.position.y += 6;
    const shift = input.down('block');
    for (let i = 1; i <= 9; i++) if (input.key('Digit' + i)) this.spawnFx((shift ? FX_BANK2 : FX_BANK1)[i - 1]);
    const look = input.axis2('look');
    this.yaw -= look.x * realDt * 2; this.pitch = clamp(this.pitch + look.y * realDt * 1.5, -0.4, 1.45);
    if (input.mouse.wheel) this.dist = clamp(this.dist * (1 + input.mouse.wheel * 0.1), 6, 220);
    this.sky.timeSpeed = this.timeFlow ? 0.25 : 0;
    // ---- the hull: sails a slow circle, rides the swell, leaves a wake
    this.sailT += dt;
    const targetSpeed = this.moving ? 8 : 0;
    this.speed = damp(this.speed, targetSpeed, 0.6, dt);
    this.heading += dt * 0.07 * (this.speed / 8);
    const fwd = this._f.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.hull.position.x += fwd.x * this.speed * dt; this.hull.position.z += fwd.z * this.speed * dt;
    this.ocean.hullPose(this.hull.position.x, this.hull.position.z, this.heading, 11, 3.8, this.hullPose);
    this.hull.position.y = damp(this.hull.position.y, this.hullPose.y - 0.15, 6, dt);
    this.hull.rotation.set(0, 0, 0);
    this.hull.rotateY(this.heading);
    const pitch = damp((this.hull.userData.p as number) ?? 0, this.hullPose.pitch, 5, dt); this.hull.userData.p = pitch;
    this.hull.rotateX(-pitch);
    this.hull.rotateZ(this.hullPose.roll * 0.9 + Math.sin(this.sailT * 0.7) * 0.02);
    this._v.copy(this.hull.position); this._v.y = this.ocean.level;
    this.ocean.addWake(this._v, fwd, 3.8, this.speed / 11, 11);
    // ---- camera orbit round the hull (or the island / the shore)
    const tg = this._t.copy(this.hull.position).setY(this.camName === 'under' ? -2 : this.hull.position.y + 3);
    const fixed = this.camName === 'island' || this.camName === 'shore' || this.camName === 'fx';
    if (this.camName === 'island') tg.set(20, 6, 10);
    if (this.camName === 'fx') tg.set(100, 2.5, 75);
    if (this.camName === 'shore') { const s = islandSea(ISLAND.mercy_rock); tg.set(s.x + s.r * 0.95, 1.2, s.z + 6); }
    const cp = Math.cos(this.pitch), r = this.dist, yaw = this.yaw + (fixed ? 0 : this.heading);
    this.camera.position.set(tg.x + Math.sin(yaw) * cp * r, tg.y + Math.sin(this.pitch) * r, tg.z + Math.cos(yaw) * cp * r);
    if (this.camName !== 'under') this.camera.position.y = Math.max(this.camera.position.y, this.ocean.heightAt(this.camera.position.x, this.camera.position.z) + 0.6);
    this.camera.lookAt(tg);
    this.sky.setFocus(fixed ? tg : this.hull.position, fixed ? 70 : 36);
    // ---- the world
    this.weather.update(dt, this.camera);
    this.sky.update(dt, this.camera);
    this.ocean.update(dt, this.camera);
    const night = 1 - ENV.uDay.value;
    for (const m of this.islands) m.update(dt, night);
    fx.update(dt, this.camera);
    if (rnd.next() < dt * 0.6 && this.speed > 3) {
      const bow = this.hull.position.clone().addScaledVector(fwd, 5.3); bow.y = this.ocean.heightAt(bow.x, bow.z) + 0.2;
      fx.play('spray', bow, { dir: fwd, scale: 0.7 });
    }
    this.hud.textContent = `SEA LAB  ${this.sky.time.toFixed(1)}h  ${WEATHERS[this.wIdx]}  cam:${this.camName}  fps:${engine.fps.toFixed(0)}  refl:${this.ocean.reflections ? 'on' : 'off'}\n` +
      `[ ] time  W weather  H hull  C camera  T flow  R reflections  1-9 fx (Shift: bank 2)  F fireball  N numbers  B drop floats` + (ENV.underwater ? '\nUNDERWATER' : '');
  }
}

export default () => new SeaLab();
