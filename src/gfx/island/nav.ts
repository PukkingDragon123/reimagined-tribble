// Walkability grid + A* for island-local paths (1 m cells, 8-connected, no cliff climbing, line-of-sight smoothing).
import * as THREE from 'three';
import type { IslandBuilder } from './builder';
import { walkTop } from './builder';

export class NavGrid {
  constructor(readonly x0: number, readonly z0: number, readonly cell: number, readonly w: number, readonly h: number, readonly open: Uint8Array, readonly height: Float32Array) {}
  static build(B: IslandBuilder, cell = 1): NavGrid {
    const b = B.T.coast.bounds(); const pad = 18; const x0 = Math.floor(b.x0 - pad), z0 = Math.floor(b.z0 - pad);
    const w = Math.ceil((b.x1 + pad - x0) / cell), h = Math.ceil((b.z1 + pad - z0) / cell);
    const open = new Uint8Array(w * h), height = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell; const k = j * w + i;
      let top: number | null = null; for (const s of B.walks) { if (s.upper) continue; const t = walkTop(s, x, z); if (t != null && (top == null || t > top)) top = t; }
      const g = B.T.heightAt(x, z); const y = top != null && top > g - 0.3 ? top : g; height[k] = y;
      const dry = y > -0.35; const steep = top == null && B.T.slopeAt(x, z) > 0.95;
      open[k] = dry && !steep && !B.blocked(x, z, 0.25) ? 1 : 0;
    }
    return new NavGrid(x0, z0, cell, w, h, open, height);
  }
  idx(x: number, z: number) { const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i; }
  walkable(x: number, z: number) { const k = this.idx(x, z); return k >= 0 && this.open[k] === 1; }
  /** nearest open cell centre to (x, z) within r cells */
  nearest(x: number, z: number, r = 8): THREE.Vector3 | null {
    const i0 = Math.floor((x - this.x0) / this.cell), j0 = Math.floor((z - this.z0) / this.cell);
    for (let rr = 0; rr <= r; rr++) for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== rr) continue; const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue; const k = j * this.w + i; if (this.open[k]) return new THREE.Vector3(this.x0 + (i + 0.5) * this.cell, this.height[k], this.z0 + (j + 0.5) * this.cell); }
    return null;
  }
  private step(a: number, b: number) { return Math.abs(this.height[a] - this.height[b]) < 0.75 * this.cell + 0.15; }
  /** A* path from a to b (island-local); returns waypoints (with ground y) or [] if unreachable */
  path(a: THREE.Vector3, b: THREE.Vector3, maxIter = 40000): THREE.Vector3[] {
    const s0 = this.nearest(a.x, a.z), g0 = this.nearest(b.x, b.z); if (!s0 || !g0) return [];
    const S = this.idx(s0.x, s0.z), G = this.idx(g0.x, g0.z); const W = this.w;
    const gs = new Float32Array(this.w * this.h).fill(Infinity); const from = new Int32Array(this.w * this.h).fill(-1); const closed = new Uint8Array(this.w * this.h);
    const heap: number[] = [], f: number[] = []; const push = (k: number, fk: number) => { heap.push(k); f.push(fk); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (f[p] <= f[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [f[p], f[i]] = [f[i], f[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const lk = heap.pop()!, lf = f.pop()!; if (heap.length) { heap[0] = lk; f[0] = lf; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && f[l] < f[m]) m = l; if (r < heap.length && f[r] < f[m]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [f[m], f[i]] = [f[i], f[m]]; i = m; } } return top; };
    const gx = G % W, gz = Math.floor(G / W); const hfn = (k: number) => { const dx = Math.abs((k % W) - gx), dz = Math.abs(Math.floor(k / W) - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    gs[S] = 0; push(S, hfn(S)); let it = 0;
    while (heap.length && it++ < maxIter) {
      const k = pop(); if (k === G) break; if (closed[k]) continue; closed[k] = 1;
      const kx = k % W, kz = Math.floor(k / W);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const nx = kx + dx, nz = kz + dz; if (nx < 0 || nz < 0 || nx >= W || nz >= this.h) continue;
        const n = nz * W + nx; if (!this.open[n] || closed[n] || !this.step(k, n)) continue;
        if (dx && dz && (!this.open[kz * W + nx] || !this.open[nz * W + kx])) continue; // no corner cutting
        const ng = gs[k] + (dx && dz ? 1.414 : 1); if (ng < gs[n]) { gs[n] = ng; from[n] = k; push(n, ng + hfn(n)); }
      }
    }
    if (from[G] < 0 && G !== S) return [];
    const cells: number[] = []; for (let k = G; k >= 0; k = k === S ? -1 : from[k]) cells.push(k); cells.reverse();
    // line-of-sight smoothing
    const out: number[] = [cells[0]]; let i = 0;
    while (i < cells.length - 1) { let j = cells.length - 1; while (j > i + 1 && !this.los(cells[i], cells[j])) j--; out.push(cells[j]); i = j; }
    return out.map((k) => new THREE.Vector3(this.x0 + ((k % W) + 0.5) * this.cell, this.height[k], this.z0 + (Math.floor(k / W) + 0.5) * this.cell));
  }
  los(a: number, b: number) {
    const W = this.w; let x0 = a % W, z0 = Math.floor(a / W); const x1 = b % W, z1 = Math.floor(b / W); const dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0), sx = x0 < x1 ? 1 : -1, sz = z0 < z1 ? 1 : -1; let err = dx - dz; let prev = a;
    for (;;) { const k = z0 * W + x0; if (!this.open[k] || !this.step(prev, k)) return false; prev = k; if (x0 === x1 && z0 === z1) return true; const e2 = 2 * err; if (e2 > -dz) { err -= dz; x0 += sx; } if (e2 < dx) { err += dx; z0 += sz; } }
  }
  /** debug: a texture-free point cloud of open cells */
  debugMesh(): THREE.Points { const p: number[] = []; for (let k = 0; k < this.open.length; k++) if (this.open[k]) p.push(this.x0 + ((k % this.w) + 0.5) * this.cell, this.height[k] + 0.15, this.z0 + (Math.floor(k / this.w) + 0.5) * this.cell); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return new THREE.Points(g, new THREE.PointsMaterial({ color: 0x40ff80, size: 3, sizeAttenuation: false })); }
}
