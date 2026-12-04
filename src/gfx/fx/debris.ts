// 3D debris: wood chips, planks, coins, stones as instanced toon meshes (one draw call per kind). They fly, tumble,
// bounce on the ground, and on the sea they float (bob on the waves, drift with the wind, then sink) — coins and stones
// sink at once with a plink. No per-frame allocations.
import * as THREE from 'three';
import { toonMat } from '../toon';

export type DebrisKind = 'chip' | 'plank' | 'coin' | 'stone';
interface KindDef { geo: () => THREE.BufferGeometry; mat: () => THREE.Material; floats: boolean; bounce: number; max: number; colors: number[]; draft: number }
const KINDS: Record<DebrisKind, KindDef> = {
  chip: { geo: () => new THREE.BoxGeometry(0.24, 0.06, 0.11), mat: () => toonMat(0xffffff), floats: true, bounce: 0.32, max: 384, colors: [0xb6773d, 0x93592c, 0xd49a5a, 0x6e401f, 0xc98a4a], draft: 0.02 },
  plank: { geo: () => new THREE.BoxGeometry(0.95, 0.07, 0.2), mat: () => toonMat(0xffffff), floats: true, bounce: 0.25, max: 96, colors: [0x93592c, 0xa8693a, 0x7a4824], draft: 0.03 },
  coin: { geo: () => new THREE.CylinderGeometry(0.075, 0.075, 0.022, 10), mat: () => toonMat(0xffffff, { emissive: 0x6a4000, emissiveIntensity: 0.55 }), floats: false, bounce: 0.42, max: 256, colors: [0xf6c83a, 0xffd85a, 0xe8b02a], draft: 0 },
  stone: { geo: () => new THREE.DodecahedronGeometry(0.12, 0), mat: () => toonMat(0xffffff, { flatShading: true }), floats: false, bounce: 0.3, max: 128, colors: [0x8a8478, 0x6e6a62, 0xa49c8c], draft: 0 },
};

class Pool {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  readonly p: Float32Array; readonly v: Float32Array; readonly e: Float32Array; readonly w: Float32Array;
  readonly s: Float32Array; readonly age: Float32Array; readonly life: Float32Array; readonly st: Uint8Array; readonly seed: Float32Array; readonly col: Float32Array;
  constructor(readonly def: KindDef) {
    const M = def.max;
    this.mesh = new THREE.InstancedMesh(def.geo(), def.mat(), M);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.userData.noInk = true;
    this.p = new Float32Array(M * 3); this.v = new Float32Array(M * 3); this.e = new Float32Array(M * 3); this.w = new Float32Array(M * 3);
    this.s = new Float32Array(M); this.age = new Float32Array(M); this.life = new Float32Array(M); this.st = new Uint8Array(M); this.seed = new Float32Array(M); this.col = new Float32Array(M * 3);
  }
  copy(i: number, j: number) {
    for (let k = 0; k < 3; k++) { this.p[j * 3 + k] = this.p[i * 3 + k]; this.v[j * 3 + k] = this.v[i * 3 + k]; this.e[j * 3 + k] = this.e[i * 3 + k]; this.w[j * 3 + k] = this.w[i * 3 + k]; this.col[j * 3 + k] = this.col[i * 3 + k]; }
    this.s[j] = this.s[i]; this.age[j] = this.age[i]; this.life[j] = this.life[i]; this.st[j] = this.st[i]; this.seed[j] = this.seed[i];
  }
}

const FLY = 0, FLOAT = 1, REST = 2, SINK = 3;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Debris {
  readonly group = new THREE.Group();
  private pools = new Map<DebrisKind, Pool>();
  /** solid ground height (null: none, only the sea) */
  ground: ((x: number, z: number) => number) | null = null;
  /** sea surface height (null: no sea) */
  water: ((x: number, z: number) => number) | null = null;
  /** wind (m/s, xz) for drift */
  readonly wind = new THREE.Vector2();
  /** a piece hit the water hard */
  onSplash: ((x: number, y: number, z: number, size: number) => void) | null = null;
  private time = 0;

  constructor() { this.group.name = 'fx-debris'; }

  private pool(kind: DebrisKind) {
    let p = this.pools.get(kind);
    if (!p) { p = new Pool(KINDS[kind]); this.pools.set(kind, p); this.group.add(p.mesh); }
    return p;
  }

  /** Throw one piece. */
  spawn(kind: DebrisKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1, life = 6) {
    const P = this.pool(kind), d = P.def;
    let i = P.n;
    if (i >= d.max) i = Math.floor(Math.random() * d.max); else P.n++;
    P.p[i * 3] = x; P.p[i * 3 + 1] = y; P.p[i * 3 + 2] = z;
    P.v[i * 3] = vx; P.v[i * 3 + 1] = vy; P.v[i * 3 + 2] = vz;
    P.e[i * 3] = Math.random() * 6.28; P.e[i * 3 + 1] = Math.random() * 6.28; P.e[i * 3 + 2] = Math.random() * 6.28;
    const sp = kind === 'coin' ? 14 : 9;
    P.w[i * 3] = (Math.random() - 0.5) * sp; P.w[i * 3 + 1] = (Math.random() - 0.5) * sp; P.w[i * 3 + 2] = (Math.random() - 0.5) * sp;
    P.s[i] = scale * (0.7 + Math.random() * 0.6); P.age[i] = 0; P.life[i] = life * (0.75 + Math.random() * 0.5); P.st[i] = FLY; P.seed[i] = Math.random() * 100;
    _c.setHex(d.colors[Math.floor(Math.random() * d.colors.length)]);
    P.col[i * 3] = _c.r; P.col[i * 3 + 1] = _c.g; P.col[i * 3 + 2] = _c.b;
  }

  get count() { let n = 0; for (const p of this.pools.values()) n += p.n; return n; }

  clear() { for (const p of this.pools.values()) { p.n = 0; p.mesh.count = 0; } }

  update(dt: number) {
    this.time += dt;
    const g = this.ground, wf = this.water, wx = this.wind.x, wz = this.wind.y;
    for (const P of this.pools.values()) {
      const d = P.def;
      let w = 0;
      for (let i = 0; i < P.n; i++) {
        const k = i * 3;
        P.age[i] += dt;
        let dead = false;
        const x = P.p[k], z = P.p[k + 2];
        const sea = wf ? wf(x, z) : -1e9, gnd = g ? g(x, z) : -1e9;
        const st = P.st[i];
        if (st === FLY) {
          P.v[k + 1] -= 9.8 * dt;
          const dr = Math.exp(-0.25 * dt); P.v[k] *= dr; P.v[k + 2] *= dr;
          P.p[k] += P.v[k] * dt; P.p[k + 1] += P.v[k + 1] * dt; P.p[k + 2] += P.v[k + 2] * dt;
          P.e[k] += P.w[k] * dt; P.e[k + 1] += P.w[k + 1] * dt; P.e[k + 2] += P.w[k + 2] * dt;
          if (P.v[k + 1] < 0 && sea > gnd && P.p[k + 1] <= sea) {
            if (P.v[k + 1] < -2.5 && this.onSplash) this.onSplash(P.p[k], sea, P.p[k + 2], P.s[i] * (d.floats ? 1 : 0.5));
            if (d.floats) { P.st[i] = FLOAT; P.v[k] *= 0.3; P.v[k + 2] *= 0.3; P.v[k + 1] = 0; P.w[k] *= 0.2; P.w[k + 1] *= 0.3; P.w[k + 2] *= 0.2; P.age[i] = 0; }
            else { P.st[i] = SINK; P.v[k] *= 0.2; P.v[k + 2] *= 0.2; P.v[k + 1] = -1.4; P.age[i] = P.life[i] - 1.6; }
          } else if (P.v[k + 1] < 0 && gnd >= sea && P.p[k + 1] <= gnd) {
            P.p[k + 1] = gnd;
            if (P.v[k + 1] < -1.6) { P.v[k + 1] *= -d.bounce; P.v[k] *= 0.55; P.v[k + 2] *= 0.55; P.w[k] *= 0.6; P.w[k + 1] *= 0.6; P.w[k + 2] *= 0.6; }
            else { P.st[i] = REST; P.v[k] = P.v[k + 1] = P.v[k + 2] = 0; P.e[k] = Math.round(P.e[k] / Math.PI) * Math.PI; P.e[k + 2] = Math.round(P.e[k + 2] / Math.PI) * Math.PI; if (d === KINDS.coin) P.e[k] = Math.round(P.e[k] / Math.PI) * Math.PI; }
          }
          if (P.age[i] > 12) dead = true;
        } else if (st === FLOAT) {
          // bob on the waves, drift with the wind, rock, then sink
          const s = P.seed[i];
          const target = sea - d.draft;
          P.p[k + 1] += (target - P.p[k + 1]) * Math.min(1, dt * 8);
          P.v[k] += (wx * 0.035 - P.v[k]) * Math.min(1, dt * 0.8); P.v[k + 2] += (wz * 0.035 - P.v[k + 2]) * Math.min(1, dt * 0.8);
          P.p[k] += P.v[k] * dt; P.p[k + 2] += P.v[k + 2] * dt;
          P.e[k] = Math.sin(this.time * 1.3 + s) * 0.18; P.e[k + 2] = Math.cos(this.time * 1.1 + s * 1.3) * 0.18; P.e[k + 1] += P.w[k + 1] * dt * 0.3;
          if (P.age[i] > P.life[i]) { P.st[i] = SINK; P.v[k + 1] = -0.25; P.age[i] = P.life[i] - 2.5; }
        } else if (st === SINK) {
          P.p[k + 1] += P.v[k + 1] * dt; P.e[k] += P.w[k] * dt * 0.4; P.e[k + 2] += P.w[k + 2] * dt * 0.4;
          if (P.age[i] > P.life[i]) dead = true;
        } else {
          if (P.age[i] > P.life[i]) dead = true;
        }
        if (dead) continue;
        if (w !== i) P.copy(i, w);
        // shrink out at the end of a rest / sink
        let sc = P.s[w];
        const left = P.life[w] - P.age[w];
        if ((P.st[w] === REST || P.st[w] === SINK) && left < 0.5) sc *= Math.max(0, left / 0.5);
        _p.set(P.p[w * 3], P.p[w * 3 + 1], P.p[w * 3 + 2]);
        _q.setFromEuler(_e.set(P.e[w * 3], P.e[w * 3 + 1], P.e[w * 3 + 2]));
        _s.setScalar(sc);
        _m.compose(_p, _q, _s);
        P.mesh.setMatrixAt(w, _m);
        _c.setRGB(P.col[w * 3], P.col[w * 3 + 1], P.col[w * 3 + 2]);
        P.mesh.setColorAt(w, _c);
        w++;
      }
      P.n = w; P.mesh.count = w;
      if (w) { P.mesh.instanceMatrix.needsUpdate = true; P.mesh.instanceColor!.needsUpdate = true; }
    }
  }

  dispose() { for (const p of this.pools.values()) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); } this.pools.clear(); }
}
