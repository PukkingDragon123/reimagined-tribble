// Ground decals: red danger telegraphs (circle / cone / line fill toward the strike), gold ally previews, rifle aim
// lines, selection / target / hover rings, order markers. One shader, pooled meshes.
import * as THREE from 'three';
import type { Telegraph, Unit } from '../sim/types';
import type { Stage } from './stage';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform vec3 uCol; uniform float uProg, uShape, uAngle, uAlpha, uTime, uLen;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// smoothstep with edge0 > edge1 is undefined in GLSL: falling edge helper
float sdn(float e0, float e1, float x){ return 1.0 - smoothstep(e1, e0, x); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  vec2 q = vec2(vUv.x, 1.0 - vUv.y); vec2 p = q * 2.0 - 1.0; float a = 0.0; float glow = 0.0; float grain = 0.75 + 0.25 * n(vUv * 38.0);
  if (uShape < 0.5) {                       // circle
    float r = length(p); if (r > 1.0) discard;
    float rim = smoothstep(0.9, 0.975, r) * (1.0 - smoothstep(0.985, 1.0, r));
    float fill = (r < uProg ? 0.42 : 0.13) * grain;
    glow = sdn(0.05, 0.0, abs(r - uProg)) * step(0.02, uProg) * (1.0 - step(0.999, uProg));
    a = max(rim, fill) + glow * 0.8;
  } else if (uShape < 1.5) {                // cone (apex at the centre, opens along +y)
    float r = length(p); float ang = atan(p.x, p.y); float hw = uAngle * 0.5;
    if (r > 1.0 || abs(ang) > hw) discard;
    float side = sdn(0.035, 0.0, (hw - abs(ang)) * r);
    float rim = max(smoothstep(0.92, 0.985, r), side);
    float fill = (r < uProg ? 0.42 : 0.12) * grain;
    glow = sdn(0.05, 0.0, abs(r - uProg)) * step(0.02, uProg) * (1.0 - step(0.999, uProg));
    a = max(rim, fill) + glow * 0.8;
  } else if (uShape < 2.5) {                // line: x across (-1..1), y along (0..1)
    float y = q.y; float x = abs(p.x);
    float rim = max(smoothstep(0.82, 0.96, x), smoothstep(0.985 - 0.4 / max(uLen, 1.0), 1.0, y));
    float fill = (y < uProg ? 0.42 : 0.12) * grain;
    glow = sdn(0.06 / max(uLen * 0.2, 1.0), 0.0, abs(y - uProg)) * step(0.02, uProg);
    a = max(rim * 0.9, fill) + glow * 0.8;
    a *= smoothstep(0.0, 0.04, y);
  } else if (uShape < 3.5) {                // ring (selection / buff): rotating ticks
    float r = length(p); if (r > 1.0) discard;
    float rim = smoothstep(0.80, 0.86, r) * (1.0 - smoothstep(0.93, 0.99, r));
    float ang = atan(p.x, p.y) / 6.2831853 + 0.5;
    float ticks = step(0.55, fract(ang * 16.0 + uTime * 0.25)) * smoothstep(0.7, 0.78, r) * (1.0 - smoothstep(0.8, 0.82, r));
    a = rim + ticks * 0.6 + sdn(0.86, 0.0, r) * 0.08;
  } else {                                  // aim: thin bright beam that firms up
    float y = q.y; float x = abs(p.x);
    float core = sdn(1.0, 0.0, x) * (0.25 + 0.75 * uProg);
    a = core * (0.5 + 0.5 * step(fract(y * uLen * 0.8 - uTime * 3.0), 0.6 + uProg * 0.4)) * smoothstep(0.0, 0.03, y) * (1.0 - smoothstep(0.92, 1.0, y));
    glow = uProg;
  }
  gl_FragColor = vec4(uCol * (1.0 + glow * 1.6), clamp(a, 0.0, 1.0) * uAlpha);
}`;

const COLORS = { danger: new THREE.Color(0.95, 0.12, 0.06), ally: new THREE.Color(1.0, 0.68, 0.22), aim: new THREE.Color(1.0, 0.18, 0.1), select: new THREE.Color(1.0, 0.8, 0.38), target: new THREE.Color(1.0, 0.22, 0.12), hover: new THREE.Color(0.95, 0.92, 0.85), order: new THREE.Color(0.5, 0.85, 1.0) };
const SHAPE = { circle: 0, cone: 1, line: 2, ring: 3, aim: 4 };
const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const lineG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5); // runs along +z from the origin

function mat() {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uCol: { value: new THREE.Color() }, uProg: { value: 0 }, uShape: { value: 0 }, uAngle: { value: 1 }, uAlpha: { value: 1 }, uTime: { value: 0 }, uLen: { value: 1 } },
  });
}

interface Live { mesh: THREE.Mesh; tel: Telegraph | null; fade: number; dead: boolean }
export class Decals {
  group = new THREE.Group();
  private live: Live[] = []; private pool: THREE.Mesh[] = [];
  private rings = new Map<string, THREE.Mesh>();
  private t = 0; private _p = new THREE.Vector3();
  constructor(private stage: Stage) { this.group.name = 'decals'; this.group.renderOrder = 2; stage.scene.add(this.group); }

  private get(line: boolean) {
    let m = this.pool.pop();
    if (!m) { m = new THREE.Mesh(line ? lineG : plane, mat()); m.renderOrder = 3; m.frustumCulled = false; }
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

  /** persistent ring under a unit: kind select | target | hover */
  ring(key: string, u: Unit | null, kind: 'select' | 'target' | 'hover' | 'order', at?: THREE.Vector3) {
    let m = this.rings.get(key);
    if (!u && !at) { if (m) m.visible = false; return; }
    if (!m) { m = this.get(false); this.rings.set(key, m); const U = (m.material as THREE.ShaderMaterial).uniforms; U.uShape.value = SHAPE.ring; }
    const U = (m.material as THREE.ShaderMaterial).uniforms; U.uCol.value.copy(COLORS[kind]); U.uAlpha.value = kind === 'hover' ? 0.45 : kind === 'order' ? 0.8 : 0.95;
    m.visible = true;
    const p = this._p;
    if (u) { this.stage.toVisual(u.region, u.pos, p); const s = (u.radius + 0.32) * 2 * (kind === 'target' ? 1.15 : 1); m.scale.set(s, 1, s); }
    else { p.copy(at!); const r = this.stage.sim.arena.regionAt(p.x, p.z); p.y = this.stage.sim.arena.heightAt(r, p.x, p.z); this.stage.toVisual(r, p, p); m.scale.set(1.3, 1, 1.3); }
    m.position.set(p.x, p.y + 0.05, p.z);
  }

  update(dt: number) {
    this.t += dt;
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
    }
  }

  clear() { for (const L of this.live) { L.mesh.removeFromParent(); this.pool.push(L.mesh); } this.live.length = 0; for (const m of this.rings.values()) m.visible = false; }
}
