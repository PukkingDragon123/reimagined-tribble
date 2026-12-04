// The battle set: sky, sea, weather, hulls (bobbing, rails synced to the sim), gangplanks, rope swings, island ground
// or the Clawhold ring. Sim positions are in the hulls' rest frame; toVisual() maps them onto the moving decks.
import * as THREE from 'three';
import { createSky, ENV, type Sky } from '../../gfx/sky';
import { createOcean, islandFromTerrain, type Ocean } from '../../gfx/ocean';
import { createWeather, type Weather, type WeatherKind } from '../../gfx/weather';
import { buildShip, type ShipModel } from '../../gfx/ship';
import { buildIsland, type IslandModel } from '../../gfx/island';
import { prop } from '../../gfx/props';
import { ISLAND } from '../../data/islands';
import type { EncounterDef } from '../../data/encounters';
import type { GroundProvider, ShipSlot } from '../sim/arena';
import type { Sim } from '../sim/sim';
import type { Link } from '../sim/types';
import { damp } from '../../core/util';
import { addHeightFade, fadeUniforms, type FadeUniforms } from './fade';

const BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _v = V(), _e = V(), _d = V(), _q = new THREE.Quaternion(), _up = V(0, 1, 0), _fwd = V(0, 0, 1), _m = new THREE.Matrix4(), _wind = new THREE.Vector2();
const TEX = new Map<string, THREE.Texture>();
export function pbrTex(dir: string, id: string, suf: string, srgb: boolean, rep = 1) {
  const key = dir + id + suf + rep; let t = TEX.get(key);
  if (!t) { t = new THREE.TextureLoader().load(`${BASE}${dir}/${id}_${suf}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.repeat.set(rep, rep); TEX.set(key, t); }
  return t;
}
function pbr(dir: string, id: string, rep: number, o: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ map: pbrTex(dir, id, 'diff', true, rep), normalMap: pbrTex(dir, id, 'nor', false, rep), roughnessMap: pbrTex(dir, id, 'arm', false, rep), aoMap: pbrTex(dir, id, 'arm', false, rep), roughness: 1, metalness: 0, ...o });
}

export interface ShipView { slot: ShipSlot; model: ShipModel; pitch: number; roll: number; heave: number; mat: THREE.Matrix4; inv: THREE.Matrix4; sails: THREE.Mesh | null; fade: FadeUniforms; sailFade: FadeUniforms; rigFade: FadeUniforms }
interface RopeView { link: Link; mesh: THREE.Mesh; end: THREE.Vector3 }

export class Stage {
  scene = new THREE.Scene();
  sky!: Sky; ocean: Ocean | null = null; weather!: Weather;
  island: IslandModel | null = null;
  ships: ShipView[] = [];
  ropes: RopeView[] = [];
  planks: THREE.Object3D[] = [];
  ring: THREE.Object3D | null = null;
  ground: GroundProvider | null = null;
  center = V();
  sim!: Sim;
  bobScale = 0.32;
  private t = 0;
  private fadeMats: THREE.Material[] = []; private ropeFade = fadeUniforms();
  /** warm lantern fill over the brawl when the key light is weak (dusk, night, storm): the fight must stay readable */
  private fill = new THREE.PointLight(0xffc38a, 0, 34, 1.5);

  /** sky / sea / weather / island: before the sim (island arenas need the ground) */
  prepare(def: EncounterDef) {
    const A = def.arena;
    this.sky = createSky(this.scene, { time: def.time ?? 10.5 });
    this.fill.castShadow = false; this.scene.add(this.fill);
    if (A.kind !== 'ring') this.ocean = createOcean(this.scene);
    this.weather = createWeather(this.scene, { sky: this.sky, ocean: this.ocean ?? undefined });
    const wk = (def.weather ?? (A.kind === 'ships' || A.kind === 'deck' ? 'breezy' : 'clear')) as WeatherKind;
    this.weather.set(wk, 0); this.ocean?.snapWeather?.();
    this.sky.setTime(def.time ?? 10.5); this.sky.timeSpeed = 0;
    if (A.kind === 'island') {
      const idef = ISLAND[A.island];
      try {
        const m = buildIsland(idef ?? A.island, { detail: 'near' });
        this.scene.add(m.group); this.island = m;
        m.group.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.receiveShadow = true; } });
        this.ocean?.setIslands([islandFromTerrain(m.group)]);
        const an = m.anchors[A.anchor]; const a = (an instanceof THREE.Vector3 ? an : m.anchors.spawn) ?? V();
        this.center.set(a.x + (A.offset?.[0] ?? 0), 0, a.z + (A.offset?.[1] ?? 0));
        const obs: { x: number; z: number; r: number }[] = [];
        for (const c of m.colliders) { const r = c.type === 'circle' ? c.r ?? 0.5 : Math.max(c.w ?? 1, c.d ?? 1) * 0.45; if (Math.hypot(c.x - this.center.x, c.z - this.center.z) < A.radius + r + 2) obs.push({ x: c.x, z: c.z, r }); }
        this.ground = { height: (x, z) => m.heightAt(x, z), walkable: (x, z) => m.walkable(x, z), obstacles: obs, seaLevel: 0 };
      } catch (e) { console.warn('[combat] island', e); this.ground = { height: () => 0.5 }; }
    }
  }

  /** hulls, planks, ropes, ring: from the sim's arena */
  build(sim: Sim) {
    this.sim = sim; const A = sim.arena;
    for (const s of A.ships) {
      let model: ShipModel;
      try { model = buildShip(s.design); } catch (e) { console.warn('[combat] ship', e); continue; }
      model.group.position.set(s.x, 0, s.z);
      model.group.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
      this.scene.add(model.group);
      let sails: THREE.Mesh | null = null, rig: THREE.Object3D | null = null;
      model.group.traverse((o) => { if (o.name === 'sails') sails = o as THREE.Mesh; else if (o.name === 'rigging') rig = o; });
      // the rig above head height dissolves under the high camera (shadows keep the full rig)
      // (the canvas goes first and lowest: a sail is a wall between the camera and the deck)
      // (long diagonal rigging would read as dotted lines through a tall fade band: it goes just above the rails)
      const fade = fadeUniforms(), sailFade = fadeUniforms(), rigFade = fadeUniforms();
      if (sails) addHeightFade(sails, sailFade, this.fadeMats);
      if (rig) addHeightFade(rig, rigFade, this.fadeMats);
      addHeightFade(model.group, fade, this.fadeMats, (me) => me !== sails && me !== rig);
      const sv: ShipView = { slot: s, model, pitch: 0, roll: 0, heave: 0, mat: new THREE.Matrix4(), inv: new THREE.Matrix4(), sails, fade, sailFade, rigFade };
      this.ships.push(sv);
      for (const r of s.rails) if (r?.broken) model.rails[r.i]?.break();
    }
    // gangplanks
    const plankMat = pbr('models/ship', 'weathered_planks', 1);
    for (const L of A.links) {
      if (L.kind === 'plank') { const o = this.plank(L, plankMat); this.planks.push(o); this.scene.add(o); }
      else this.rope(L);
    }
    if (A.def.kind === 'ring') this.buildRing(A.def.radius);
    const c = A.center; this.sky.setFocus(V(c.x, 0, c.z), Math.max(24, A.extent * 1.8));
  }

  private plank(L: Link, mat: THREE.Material) {
    const len = Math.hypot(L.b.x - L.a.x, L.b.z - L.a.z) + 0.9, w = 0.62, th = 0.08;
    const g = new THREE.BoxGeometry(len, th, w, 16, 1, 2);
    const P = g.attributes.position; const uv = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i); const t = x / len + 0.5;
      P.setY(i, P.getY(i) + Math.sin(t * Math.PI) * 0.12);
    }
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len * 0.5, uv.getY(i) * 0.35);
    g.computeVertexNormals();
    const grp = new THREE.Group();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; grp.add(m);
    // battens nailed across, rope lashings at the ends
    const bat = new THREE.BoxGeometry(0.07, 0.05, w + 0.1); const batMat = pbr('models/ship', 'weathered_brown_planks', 0.4);
    for (let i = -2; i <= 2; i++) { const b = new THREE.Mesh(bat, batMat); const t = i / 5 + 0.5; b.position.set(i * len * 0.18, th / 2 + 0.02 + Math.sin(t * Math.PI) * 0.12, 0); b.castShadow = true; grp.add(b); }
    const mid = V((L.a.x + L.b.x) / 2, (L.a.y + L.b.y) / 2 + th / 2, (L.a.z + L.b.z) / 2);
    grp.position.copy(mid); grp.rotation.y = Math.atan2(-(L.b.z - L.a.z), L.b.x - L.a.x);
    grp.rotation.z = Math.atan2(L.b.y - L.a.y, Math.hypot(L.b.x - L.a.x, L.b.z - L.a.z)) * (L.b.x > L.a.x ? 1 : -1);
    grp.userData.link = L;
    return grp;
  }

  private rope(L: Link) {
    const mat = pbr('models/ship', 'rough_linen', 1, { color: 0xb39a6a });
    const g = new THREE.CylinderGeometry(0.028, 0.028, 1, 6, 1, true); g.translate(0, 0.5, 0);
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; this.scene.add(mesh); addHeightFade(mesh, this.ropeFade, this.fadeMats);
    const r: RopeView = { link: L, mesh, end: L.a.clone().setY(L.a.y + 1.1) };
    this.ropes.push(r);
  }

  private buildRing(radius: number) {
    try {
      const shell = prop('crab_shell_arena', { r: radius + 5.75, seed: 3 } as never);
      shell.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
      this.scene.add(shell); this.ring = shell;
    } catch (e) { console.warn('[combat] ring', e); }
    const sand = pbr('models/tex', 'coast_sand_01', 6);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(radius + 6, 64).rotateX(-Math.PI / 2), sand); floor.receiveShadow = true; floor.position.y = 0.01;
    this.scene.add(floor);
  }

  // ---------------------------------------------------------------- mapping
  shipView(region: number): ShipView | null { const s = this.sim.arena.shipOf(region); return s ? this.ships.find((v) => v.slot === s) ?? null : null; }
  /** sim (rest frame) -> world on the bobbing deck */
  toVisual(region: number, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p);
    if (region < 0) { if (this.ocean && p.y <= this.sim.arena.seaLevel + 0.05) out.y = this.ocean.heightAt(p.x, p.z); return out; }
    const R = this.sim.arena.regions[region];
    if (R.kind === 'deck') { const v = this.shipView(region); if (v) out.applyMatrix4(v.mat); }
    else if (R.kind === 'plank' && R.link) {
      const L = R.link; const t = this.sim.arena.plankT(L, p.x, p.z);
      const va = this.shipView(L.ra), vb = this.shipView(L.rb);
      if (va && vb) { const a = _v.copy(p).applyMatrix4(va.mat); out.applyMatrix4(vb.mat).lerp(a, 1 - t); }
    }
    return out;
  }
  /** visual ground under a world point (ragdolls, fx): deck, plank, island, ring or sea */
  groundAt = (x: number, z: number): number => {
    const sim = this.sim; if (!sim) return 0;
    const r = sim.arena.regionAt(x, z);
    if (r >= 0) { _v.set(x, sim.arena.heightAt(r, x, z), z); return this.toVisual(r, _v, _v).y; }
    if (this.island) return Math.max(this.island.heightAt(x, z), this.ocean ? this.ocean.heightAt(x, z) - 0.6 : -1);
    return this.ocean ? this.ocean.heightAt(x, z) - 0.45 : 0;
  };

  // ---------------------------------------------------------------- per frame
  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.t += dt;
    this.weather.update(dt, camera);
    this.sky.update(dt, camera);
    const night = 1 - (ENV.uDay?.value ?? 1);
    { const k = ENV.uKeyCol?.value; const keyL = k ? k.r * 0.2126 + k.g * 0.7152 + k.b * 0.0722 : 3;
      const dark = THREE.MathUtils.clamp(1 - keyL / 1.3, 0, 1);
      this.fill.intensity = this.t < 0.5 ? dark * 20 : damp(this.fill.intensity, dark * 20, 2, dt); // never toggles visible: a light count change recompiles every lit shader
      this.fill.position.set(focus.x, focus.y + 6.5, focus.z); }
    for (const v of this.ships) {
      const s = v.slot; const m = v.model;
      if (this.ocean) {
        const pose = this.ocean.hullPose(s.x, s.z, 0, m.length, m.beam);
        v.heave = damp(v.heave, pose.y * this.bobScale, 4, dt); v.pitch = damp(v.pitch, pose.pitch * this.bobScale, 4, dt); v.roll = damp(v.roll, pose.roll * this.bobScale + Math.sin(this.t * 0.6 + s.idx * 2) * 0.006, 4, dt);
        // mask kept well inside the waterline: the hull heaves and rolls on the swell (a full-beam mask shows the sky through)
        this.ocean.addWake(_v.set(s.x, this.ocean.level ?? 0, s.z), _fwd, m.beam * 0.7, 0.05, m.length * 0.96, true);
      }
      const g = m.group; g.position.set(s.x, v.heave, s.z); g.rotation.set(0, 0, 0); g.rotateX(-v.pitch); g.rotateZ(v.roll);
      g.updateMatrixWorld(true);
      // rest-frame -> world: world = G * (p - origin)
      v.mat.copy(g.matrixWorld).multiply(_m.makeTranslation(-s.x, 0, -s.z)); v.inv.copy(v.mat).invert();
      m.setWind?.(_wind.set(ENV.uWind.value.x, ENV.uWind.value.y), Math.min(1, ENV.uWind.value.length() / 12));
      m.update(dt, night);
      // the rig dissolves from just above head height; a low (cutscene) camera sees the whole ship
      const deckW = g.position.y + m.deckY, above = camera.position.y - deckW;
      v.fade.uCbY0.value = deckW + 2.2; v.fade.uCbLen.value = 2.4;
      v.fade.uCbAmt.value = damp(v.fade.uCbAmt.value, THREE.MathUtils.smoothstep(above, 4.0, 7.5), 4, dt);
      v.sailFade.uCbY0.value = deckW + 0.5; v.sailFade.uCbLen.value = 1.2; v.sailFade.uCbAmt.value = v.fade.uCbAmt.value;
      v.rigFade.uCbY0.value = deckW + 1.0; v.rigFade.uCbLen.value = 0.7; v.rigFade.uCbAmt.value = v.fade.uCbAmt.value;
    }
    if (this.ships.length) { const f = this.ships[0].fade, r = this.ropeFade; r.uCbY0.value = f.uCbY0.value + 0.3; r.uCbLen.value = 0.9; r.uCbAmt.value = f.uCbAmt.value; }
    // planks ride between the hulls
    for (const o of this.planks) { const L = o.userData.link as Link; const va = this.shipView(L.ra), vb = this.shipView(L.rb); if (!va || !vb) continue; o.position.y = (va.heave + vb.heave) / 2 + (L.a.y + L.b.y) / 2 + 0.04; }
    // ropes: from the pivot to whoever swings on them, else tied off at the near end
    for (const r of this.ropes) {
      const L = r.link; const top = _v.copy(L.top!);
      let rider = null as (typeof this.sim.units)[number] | null;
      for (const u of this.sim.units) if (u.rope && u.rope.link === L) { rider = u; break; }
      if (rider) _e.set(rider.pos.x, rider.pos.y + rider.height * 0.95, rider.pos.z);
      else { _e.copy(L.a); _e.y += 1.05; const sv = this.shipView(L.ra); if (sv) _e.applyMatrix4(sv.mat); }
      r.end.lerp(_e, rider ? 1 : Math.min(1, dt * 6));
      const d = _d.subVectors(r.end, top); const len = d.length();
      r.mesh.position.copy(top); _q.setFromUnitVectors(_up, d.normalize()); r.mesh.quaternion.copy(_q); r.mesh.scale.set(1, len, 1);
    }
    if (this.island) this.island.update(dt, night, focus);
    this.ocean?.update(dt, camera);
  }

  breakRail(region: number, i: number) { const v = this.shipView(region); v?.model.rails[i]?.break(); }

  dispose() {
    this.weather?.dispose?.(); this.sky?.dispose?.();
    for (const v of this.ships) v.model.dispose();
    for (const m of this.fadeMats) m.dispose(); this.fadeMats.length = 0;
    this.island?.dispose?.();
    this.scene.clear();
  }
}
