// Ground decals, drawn as pixel art (~12 art pixels per metre, hard edges, coloured ink outline): red danger telegraphs
// (circle / cone / line filling toward the strike), gold ally previews, rifle aim lines, a chalk X under the target,
// dashed chalk circles for hover / the pad cursor / unit orders. Selection is a 3D rope ring on stakes and a ground
// order plants a flag pin (marks.ts). One shader, pooled meshes.
import * as THREE from 'three';
import type { Telegraph, Unit } from '../sim/types';
import type { Stage } from './stage';
import { RopeRing, FlagPin } from './marks';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform vec3 uCol; uniform float uProg, uShape, uAngle, uAlpha, uTime, uLen; uniform vec2 uPix;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  // pixel art: the decal is drawn on a grid of art pixels (~12 per metre), hard-edged, with a coloured ink outline
  vec2 cell = floor(vUv * uPix); vec2 uv = (cell + 0.5) / uPix;
  vec2 q = vec2(uv.x, 1.0 - uv.y); vec2 p = q * 2.0 - 1.0;
  float px = 2.0 / max(uPix.x, 1.0);                    // one art pixel in p units
  float grain = h(cell);
  vec3 ink = uCol * 0.38; vec3 col = uCol; float a = 0.0;
  if (uShape < 0.5) {                       // circle, filling outward
    float r = length(p); float d = (1.0 - r) / px; if (d < 0.0) discard;
    float front = step(abs(r - uProg), px * 0.75) * step(0.02, uProg) * (1.0 - step(0.999, uProg));
    a = r < uProg ? 0.5 : 0.18; a += (grain - 0.5) * 0.1;
    if (front > 0.5) { col = min(uCol * 1.6 + 0.2, vec3(1.0)); a = 0.95; }
    if (d < 1.0) { col = ink; a = 0.95; }
  } else if (uShape < 1.5) {                // cone (apex at the centre, opens along +y)
    float r = length(p); float ang = atan(p.x, p.y); float hw = uAngle * 0.5;
    float d = min((1.0 - r) / px, (hw - abs(ang)) * max(r, px) / px); if (d < 0.0) discard;
    float front = step(abs(r - uProg), px * 0.75) * step(0.02, uProg) * (1.0 - step(0.999, uProg));
    a = r < uProg ? 0.5 : 0.17; a += (grain - 0.5) * 0.1;
    if (front > 0.5) { col = min(uCol * 1.6 + 0.2, vec3(1.0)); a = 0.95; }
    if (d < 1.0) { col = ink; a = 0.95; }
  } else if (uShape < 2.5) {                // line: x across (-1..1), y along (0..1)
    float y = q.y; float dx = (1.0 - abs(p.x)) / px; float dy = min(y, 1.0 - y) * uPix.y;
    a = y < uProg ? 0.5 : 0.17; a += (grain - 0.5) * 0.1;
    if (abs(y - uProg) * uPix.y < 0.75 && uProg > 0.02) { col = min(uCol * 1.6 + 0.2, vec3(1.0)); a = 0.95; }
    if (min(dx, dy) < 1.0) { col = ink; a = 0.95; }
  } else if (uShape < 3.5) {                // chalk circle (uAngle > 0.5: dashed), hover / unit orders
    float r = length(p); if (r > 1.0) discard;
    float band = step(1.0 - px * 2.0, r) * step(r, 1.0 - px * 0.01);
    float ang = atan(p.x, p.y) / 6.2831853 + 0.5;
    float dash = uAngle > 0.5 ? step(0.42, fract(ang * 14.0 + uTime * 0.12)) : 1.0;
    a = band * dash * step(0.22, grain) * 0.9;           // chalk: a few pixels missing
  } else if (uShape < 4.5) {                // aim: dotted pixel beam that firms up
    float y = q.y; float x = abs(p.x);
    a = step(x, 0.55) * step(0.5, fract(y * uLen * 2.0 - uTime * 3.0)) * (0.35 + 0.65 * uProg) * step(px, y) * step(y, 1.0 - px);
    if (uProg > 0.85) col = min(uCol * 1.5 + 0.2, vec3(1.0));
  } else {                                  // chalk X (target), with a faint scuffed ring
    float d1 = abs(p.x - p.y) * 0.7071, d2 = abs(p.x + p.y) * 0.7071; float w = px * 1.6;
    float arm = step(length(p), 0.78);
    float x = arm * max(step(d1, w), step(d2, w)) * step(0.16, grain);
    float r = length(p); float ring = step(1.0 - px * 1.5, r) * step(r, 1.0) * step(0.55, grain);
    if (r > 1.0) discard;
    a = max(x, ring * 0.6) * (0.85 + 0.15 * sin(uTime * 6.0));
    if (x > 0.5 && (step(d1, w * 0.45) + step(d2, w * 0.45)) < 0.5) col = ink * 1.6;   // chalk edge darker
  }
  if (a < 0.04) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uAlpha);
}`;

const COLORS = { danger: new THREE.Color(0.95, 0.12, 0.06), ally: new THREE.Color(1.0, 0.68, 0.22), aim: new THREE.Color(1.0, 0.18, 0.1), select: new THREE.Color(1.0, 0.8, 0.38), target: new THREE.Color(1.0, 0.3, 0.2), hover: new THREE.Color(0.96, 0.94, 0.88), order: new THREE.Color(0.45, 0.78, 1.0) };
const SHAPE = { circle: 0, cone: 1, line: 2, ring: 3, aim: 4, x: 5 };
const PPM = 12; // art pixels per metre
const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const lineG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5); // runs along +z from the origin

function mat() {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uCol: { value: new THREE.Color() }, uProg: { value: 0 }, uShape: { value: 0 }, uAngle: { value: 1 }, uAlpha: { value: 1 }, uTime: { value: 0 }, uLen: { value: 1 }, uPix: { value: new THREE.Vector2(12, 12) } },
  });
}

interface Live { mesh: THREE.Mesh; tel: Telegraph | null; fade: number; dead: boolean }
export class Decals {
  group = new THREE.Group();
  private live: Live[] = []; private pool: THREE.Mesh[] = [];
  private rings = new Map<string, THREE.Mesh>();
  private t = 0; private _p = new THREE.Vector3(); private _q = new THREE.Vector3();
  /** selection: a gold rope ring on stakes; ground orders: a flag pin (3D, styled like the world) */
  private rope: RopeRing; private flag: FlagPin;
  private ropeP = new THREE.Vector3(); private ropeOn = false; private ropeR = 1; private ropeKey: unknown = null; private flagP = new THREE.Vector3(); private flagOn = false;
  constructor(private stage: Stage) {
    this.group.name = 'decals'; this.group.renderOrder = 2; this.group.userData.noStyle = true; this.group.userData.noInk = true; stage.scene.add(this.group);
    this.rope = new RopeRing(stage.scene); this.flag = new FlagPin(stage.scene);
  }

  private get(line: boolean) {
    let m = this.pool.pop();
    if (!m) { m = new THREE.Mesh(line ? lineG : plane, mat()); m.renderOrder = 3; m.frustumCulled = false; m.userData.noStyle = true; m.userData.noInk = true; }
    m.geometry = line ? lineG : plane; m.visible = true; this.group.add(m); return m;
  }

  telegraph(tel: Telegraph) {
    const line = tel.shape === 'line'; const m = this.get(line);
    const U = (m.material as THREE.ShaderMaterial).uniforms;
    const kind = tel.kind === 'aim' ? 'aim' : tel.kind === 'ally' ? 'ally' : 'danger';
    U.uCol.value.copy(COLORS[kind]); U.uShape.value = tel.kind === 'aim' ? SHAPE.aim : SHAPE[tel.shape]; U.uAngle.value = tel.angle; U.uProg.value = 0; U.uAlpha.value = 0; U.uLen.value = tel.len;
    this.live.push({ mesh: m, tel, fade: 0, dead: false });
  }
  end(tel: Telegraph) { for (const L of this.live) if (L.tel === tel) L.dead = true; }

  /** persistent marker for a unit or a ground point: select (rope ring) | target (chalk X) | hover (dashed chalk) |
   *  order (flag pin on a point, chalk circle on a unit) */
  ring(key: string, u: Unit | null, kind: 'select' | 'target' | 'hover' | 'order', at?: THREE.Vector3) {
    if (kind === 'select') { // 3D rope ring, animated in update()
      this.ropeOn = !!u; if (u) { this.stage.toVisual(u.region, u.pos, this.ropeP); this.ropeR = u.radius + 0.36; this.ropeKey = u; }
      return;
    }
    if (kind === 'order' && !u) { // ground order: flag pin
      this.flagOn = !!at; if (at) { const p = this._q.copy(at); const r = this.stage.sim.arena.regionAt(p.x, p.z); p.y = this.stage.sim.arena.heightAt(r, p.x, p.z); this.stage.toVisual(r, p, this.flagP); }
      const m0 = this.rings.get(key); if (m0) m0.visible = false;
      return;
    }
    let m = this.rings.get(key);
    if (!u && !at) { if (m) m.visible = false; return; }
    if (!m) { m = this.get(false); this.rings.set(key, m); }
    const U = (m.material as THREE.ShaderMaterial).uniforms;
    U.uShape.value = kind === 'target' ? SHAPE.x : SHAPE.ring; U.uAngle.value = kind === 'hover' ? 1 : 0;
    U.uCol.value.copy(COLORS[kind]); U.uAlpha.value = kind === 'hover' ? 0.6 : 0.95;
    m.visible = true;
    const p = this._p;
    if (u) { this.stage.toVisual(u.region, u.pos, p); const s = (u.radius + 0.32) * 2 * (kind === 'target' ? 1.1 : 1); m.scale.set(s, 1, s); }
    else { p.copy(at!); const r = this.stage.sim.arena.regionAt(p.x, p.z); p.y = this.stage.sim.arena.heightAt(r, p.x, p.z); this.stage.toVisual(r, p, p); m.scale.set(1.1, 1, 1.1); }
    U.uPix.value.set(Math.max(8, Math.round(m.scale.x * PPM)), Math.max(8, Math.round(m.scale.z * PPM)));
    m.position.set(p.x, p.y + 0.05, p.z);
  }

  update(dt: number, camYaw = 2.55) {
    this.t += dt;
    this.rope.set(this.ropeOn ? this.ropeP : null, this.ropeR, dt, this.ropeKey);
    this.flag.set(this.flagOn ? this.flagP : null, dt, camYaw);
    for (const m of this.rings.values()) (m.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const L = this.live[i]; const T = L.tel!; const m = L.mesh; const U = (m.material as THREE.ShaderMaterial).uniforms;
      U.uTime.value = this.t;
      L.fade = Math.min(1, L.fade + dt * 8);
      if (L.dead) { U.uAlpha.value -= dt * 5; if (U.uAlpha.value <= 0) { m.visible = false; m.removeFromParent(); this.pool.push(m); this.live.splice(i, 1); } continue; }
      U.uAlpha.value = L.fade * (T.kind === 'ally' ? 0.75 : 0.95);
      U.uProg.value = Math.min(1, T.t / Math.max(0.01, T.dur));
      const region = T.follow ? T.follow.region : this.stage.sim.arena.regionAt(T.pos.x, T.pos.z);
      const p = this.stage.toVisual(region, T.pos, this._p);
      const y = (T.follow ? p.y : this.stage.groundAt(T.pos.x, T.pos.z)) + 0.06;
      m.position.set(p.x, y, p.z);
      const dir = T.follow && T.shape !== 'circle' && T.shape !== 'ring' && T.owner ? T.owner.facing : T.dir;
      if (T.shape === 'line') { m.rotation.set(0, dir, 0); m.scale.set(T.w, 1, T.len); }
      else if (T.shape === 'cone') { m.rotation.set(0, dir, 0); m.scale.set(T.r * 2, 1, T.r * 2); }
      else { m.rotation.set(0, 0, 0); m.scale.set(T.r * 2, 1, T.r * 2); }
      U.uPix.value.set(Math.max(6, Math.round(m.scale.x * PPM)), Math.max(6, Math.round(m.scale.z * PPM)));
    }
  }

  clear() { for (const L of this.live) { L.mesh.removeFromParent(); this.pool.push(L.mesh); } this.live.length = 0; for (const m of this.rings.values()) m.visible = false; this.ropeOn = this.flagOn = false; }
  dispose() {
    this.clear(); this.rope.dispose(); this.flag.dispose();
    for (const m of [...this.pool, ...this.rings.values()]) (m.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
