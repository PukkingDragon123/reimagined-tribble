// Segment mesher (ported from the owner's low-poly people, didactic-broccoli/src/people/mesh.js).
// A character is a list of rigid segments: prisms between two horizontal cross-sections (chamfered rectangles or
// ellipses), each riding one bone. Every prism face gets its own texel rectangle with an exact planar mapping
// (square texels, no affine warp); front faces of segments marked block:'face' share one planar 'face block' so the
// face is painted as a single image. Normals are smoothed per smoothing group (cel bands follow the form and the
// inverted-hull ink outline stays closed). Cloth segments are emitted last so their vertices form one contiguous range.
import * as THREE from 'three';

export type V3 = [number, number, number];
/** cross-section: centre x, centre z, half width x, half depth z */
export type R4 = [number, number, number, number];
export interface Seg {
  part: string; bone: string; mat: string;
  y0: number; y1: number; b: R4; t: R4;
  /** chamfer (fraction of the smaller half size), ignored for round rings */
  ch: number;
  caps: 'both' | 'top' | 'bot' | 'none';
  /** texel density multiplier */
  dens: number;
  /** also build a mirrored copy on the R bone (x negated); gets its own texels */
  mirror?: boolean;
  /** rotate the whole prism about pivot p (euler XYZ) */
  rot?: { p: V3; e: V3 };
  /** front faces go into the planar face block */
  block?: 'face';
  /** keep hard face normals */
  flat?: boolean;
  /** ring sides: 8 (chamfered rect, default), 4 (box), 6, 10, 12 (ellipse) */
  sides?: number;
  /** normals are smoothed across segments sharing a group */
  group?: string;
  /** vertices simulated as cloth (emitted last) */
  cloth?: boolean;
  /** painter payload (colours, pattern ids...) */
  data?: any;
  /** leave a gap in the ring: [centre angle, half angle] (radians, 0 = +z front, +PI/2 = +x); side faces inside are skipped */
  open?: [number, number];
  /** also emit inward-facing copies of the side faces (own texels; painted as lining) for open / thin shells */
  inner?: boolean;
  /** shift the top ring forward/back (shear), in metres (used by lofts) */
  _id?: number;
}

export const seg = (part: string, bone: string, mat: string, y0: number, y1: number, b: R4, t?: R4 | null, o: Partial<Seg> = {}): Seg =>
  ({ part, bone, mat, y0, y1, b, t: t || b, ch: 0.3, caps: 'both', dens: 1, ...o });

const PAD = 1;

function ring(y: number, r: R4, ch: number, sides: number): V3[] {
  const [cx, cz, hx, hz] = r;
  if (sides !== 4 && sides !== 8) {
    const out: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      out.push([cx + Math.sin(a) * hx, y, cz + Math.cos(a) * hz]);
    }
    return out;
  }
  const c = sides === 4 ? 0 : ch * Math.min(hx, hz);
  if (c < 1e-5) return [[cx + hx, y, cz + hz], [cx - hx, y, cz + hz], [cx - hx, y, cz - hz], [cx + hx, y, cz - hz]];
  return [[cx + hx, y, cz + hz - c], [cx + hx - c, y, cz + hz], [cx - hx + c, y, cz + hz], [cx - hx, y, cz + hz - c],
    [cx - hx, y, cz - hz + c], [cx - hx + c, y, cz - hz], [cx + hx - c, y, cz - hz], [cx + hx, y, cz - hz + c]];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export interface Face {
  seg: Seg; kind: 'side' | 'top' | 'bot'; pts: V3[]; N: V3; tris: number[];
  U?: V3; V?: V3; o?: V3; s0?: number; s1?: number; r0?: number; r1?: number;
  rect?: { w: number; h: number; x?: number; y?: number }; dens?: number; block?: boolean;
  /** this copy is the mirrored (right side) one */
  mir?: boolean;
  /** inward-facing lining copy */
  inner?: boolean;
  /** smoothed normals per point (filled by buildMesh) */
  sn?: V3[];
}

const _m4 = new THREE.Matrix4(), _e = new THREE.Euler(), _v = new THREE.Vector3();
function segFaces(s: Seg, mir: boolean): Face[] {
  const sides = s.sides || 8;
  let B = ring(s.y0, s.b, s.ch, sides), T = ring(s.y1, s.t, s.ch, sides);
  if (s.rot) {
    _m4.makeRotationFromEuler(_e.set(s.rot.e[0], s.rot.e[1], s.rot.e[2], 'XYZ'));
    for (const p of [...B, ...T]) {
      _v.set(p[0] - s.rot.p[0], p[1] - s.rot.p[1], p[2] - s.rot.p[2]).applyMatrix4(_m4);
      p[0] = _v.x + s.rot.p[0]; p[1] = _v.y + s.rot.p[1]; p[2] = _v.z + s.rot.p[2];
    }
  }
  if (mir) {
    // mirror x and reverse ring order so windings stay outward
    const m = (P: V3[]) => P.map((p) => [-p[0], p[1], p[2]] as V3).reverse();
    B = m(B); T = m(T);
  }
  const avg = (P: V3[]): V3 => { const c: V3 = [0, 0, 0]; for (const p of P) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return [c[0] / P.length, c[1] / P.length, c[2] / P.length]; };
  const cB = avg(B), cT = avg(T);
  const c: V3 = [(cB[0] + cT[0]) / 2, (cB[1] + cT[1]) / 2, (cB[2] + cT[2]) / 2];
  const upRaw = sub(cT, cB);
  const up: V3 = Math.hypot(...upRaw) < 1e-6 ? [0, 1, 0] : norm(upRaw);
  const out: Face[] = [];
  const n = B.length;
  for (let i = 0; i < n; i++) {
    const a = B[i], b = B[(i + 1) % n], tb = T[(i + 1) % n], ta = T[i];
    if (Math.hypot(...sub(a, b)) < 1e-6 && Math.hypot(...sub(ta, tb)) < 1e-6) continue;
    let N = norm(cross(sub(b, a), sub(Math.hypot(...sub(ta, a)) > 1e-6 ? ta : tb, a)));
    const mid: V3 = [(a[0] + b[0] + ta[0] + tb[0]) / 4, (a[1] + b[1] + ta[1] + tb[1]) / 4, (a[2] + b[2] + ta[2] + tb[2]) / 4];
    if (s.open) {
      let ang = Math.atan2(mid[0] - c[0], mid[2] - c[2]) - (mir ? -s.open[0] : s.open[0]);
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      if (Math.abs(ang) < s.open[1]) continue;
    }
    let pts: V3[] = [a, b, tb, ta];
    const rel = sub(mid, c); const ax = dot(rel, up); const radial: V3 = [rel[0] - up[0] * ax, rel[1] - up[1] * ax, rel[2] - up[2] * ax];
    if (dot(N, radial) < 0) { N = [-N[0], -N[1], -N[2]]; pts = [b, a, ta, tb]; }
    // degenerate top (pointed tip): a triangle
    if (Math.hypot(...sub(ta, tb)) < 1e-6) out.push({ seg: s, kind: 'side', pts: [pts[0], pts[1], pts[2]], N, tris: [0, 1, 2], mir });
    else if (Math.hypot(...sub(a, b)) < 1e-6) out.push({ seg: s, kind: 'side', pts: [pts[0], pts[2], pts[3]], N, tris: [0, 1, 2], mir });
    else out.push({ seg: s, kind: 'side', pts, N, tris: [0, 1, 2, 0, 2, 3], mir });
  }
  const cap = (P: V3[], top: boolean) => {
    // skip a collapsed cap (pointed end)
    let span = 0; for (const p of P) span = Math.max(span, Math.hypot(...sub(p, P[0])));
    if (span < 1e-5) return;
    const N: V3 = top ? up : [-up[0], -up[1], -up[2]];
    const pts = top ? [...P] : [...P].reverse();
    const t: number[] = [];
    for (let i = 1; i < pts.length - 1; i++) t.push(0, i, i + 1);
    const w = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
    if (dot(w, N) < 0) for (let i = 0; i < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
    out.push({ seg: s, kind: top ? 'top' : 'bot', pts, N, tris: t, mir });
  };
  if (s.caps === 'both' || s.caps === 'top') cap(T, true);
  if (s.caps === 'both' || s.caps === 'bot') cap(B, false);
  if (s.inner) {
    const n0 = out.length;
    for (let k = 0; k < n0; k++) {
      const f = out[k]; if (f.kind !== 'side') continue;
      const pts = [...f.pts].reverse();
      const t: number[] = []; for (let i = 1; i < pts.length - 1; i++) t.push(0, i, i + 1);
      out.push({ seg: s, kind: 'side', pts, N: [-f.N[0], -f.N[1], -f.N[2]], tris: t, mir, inner: true });
    }
  }
  for (const f of out) {
    let V: V3;
    if (f.kind === 'side') { V = sub(f.pts[f.pts.length - 1], f.pts[0]); const k = dot(V, f.N); V = [V[0] - f.N[0] * k, V[1] - f.N[1] * k, V[2] - f.N[2] * k]; if (Math.hypot(...V) < 1e-6) V = [0, 1, 0]; V = norm(V); }
    else { V = f.kind === 'top' ? [0, 0, -1] : [0, 0, 1]; const k = dot(V, f.N); V = [V[0] - f.N[0] * k, V[1] - f.N[1] * k, V[2] - f.N[2] * k]; if (Math.hypot(...V) < 1e-4) V = [0, 1, 0]; V = norm(V); }
    f.V = V; f.U = norm(cross(V, f.N));
    f.o = f.pts[0];
    let s0 = Infinity, s1 = -Infinity, r0 = Infinity, r1 = -Infinity;
    for (const p of f.pts) { const d = sub(p, f.o); const u = dot(d, f.U), v = dot(d, f.V); s0 = Math.min(s0, u); s1 = Math.max(s1, u); r0 = Math.min(r0, v); r1 = Math.max(r1, v); }
    f.s0 = s0; f.s1 = s1; f.r0 = r0; f.r1 = r1;
  }
  return out;
}

/** Skyline bottom-left packing into S x S; false on overflow. */
function pack(rects: { w: number; h: number; x?: number; y?: number }[], S: number) {
  const sky = new Int16Array(S);
  const order = [...rects].sort((a, b) => b.h - a.h || b.w - a.w);
  for (const r of order) {
    if (r.w > S) return false;
    let bx = -1, by = 1e9;
    for (let x = 0; x + r.w <= S; x++) {
      const left = x === 0 || sky[x] !== sky[x - 1];
      const right = x + r.w === S || sky[x + r.w] !== sky[x + r.w - 1];
      if (!left && !right) continue;
      let y = 0;
      for (let i = x; i < x + r.w; i++) if (sky[i] > y) { y = sky[i]; if (y >= by) break; }
      if (y < by) { by = y; bx = x; }
    }
    if (by + r.h > S) return false;
    r.x = bx; r.y = by;
    for (let i = bx; i < bx + r.w; i++) sky[i] = by + r.h;
  }
  return true;
}

export interface FaceBlock { x: number; y: number; w: number; h: number; x0: number; y1: number; dens: number; rect?: any }
export interface BuiltMesh {
  geometry: THREE.BufferGeometry; faces: Face[]; block: FaceBlock | null; tris: number; size: number;
  /** first vertex and vertex count of the cloth range */
  cloth: [number, number];
}

/**
 * Build the skinned geometry for `segs`. boneIndex maps bone names to skeleton indices. size: atlas px.
 * face: { hw, crown, chin, px } — the face block covers x in [-hw, hw], y in [chin, crown] at ~px pixels wide.
 * baseDens: texel density (px per metre) the packer starts from before shrinking to fit.
 */
export function buildMesh(segs: Seg[], boneIndex: Record<string, number>, size: number, face: { hw: number; crown: number; chin: number; px: number } | null, baseDens = 120): BuiltMesh {
  const faces: Face[] = [];
  segs.forEach((s, i) => { s._id = i; for (const f of segFaces(s, false)) faces.push(f); if (s.mirror) for (const f of segFaces(s, true)) faces.push(f); });
  // ---- smooth normals per group (position-keyed)
  const acc = new Map<string, V3>();
  const key = (f: Face, p: V3) => `${f.seg.group ?? 's' + f.seg._id}|${f.mir ? 1 : 0}${f.inner ? 'i' : ''}|${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)},${Math.round(p[2] * 2000)}`;
  for (const f of faces) {
    if (f.seg.flat) continue;
    // area weight
    let area = 0;
    for (let i = 0; i < f.tris.length; i += 3) { const a = f.pts[f.tris[i]], b = f.pts[f.tris[i + 1]], c = f.pts[f.tris[i + 2]]; area += Math.hypot(...cross(sub(b, a), sub(c, a))) * 0.5; }
    const w = Math.max(1e-6, Math.sqrt(area));
    for (const p of f.pts) { const k = key(f, p); const n = acc.get(k) || [0, 0, 0]; n[0] += f.N[0] * w; n[1] += f.N[1] * w; n[2] += f.N[2] * w; acc.set(k, n); }
  }
  for (const f of faces) f.sn = f.pts.map((p) => (f.seg.flat ? f.N : norm(acc.get(key(f, p)) || f.N)));
  // ---- face block: front faces of block segments, planar on x / y
  let block: FaceBlock | null = null;
  const loose: Face[] = [];
  if (face) {
    const w = face.px | 1;
    const dens = w / (face.hw * 2);
    block = { x: 0, y: 0, w, h: Math.ceil((face.crown - face.chin) * dens) + 1, x0: -face.hw, y1: face.crown, dens };
  }
  for (const f of faces) {
    if (block && f.seg.block === 'face' && f.kind !== 'bot' && f.N[2] > 0.42 && !f.mir) { f.block = true; continue; }
    loose.push(f);
  }
  const blockRect = block ? { w: block.w + PAD * 2, h: block.h + PAD * 2, x: 0, y: 0 } : null;
  const sizeAt = (f: Face, scale: number) => {
    f.dens = baseDens * scale * (f.seg.dens || 1) * (f.kind === 'side' ? 1 : 0.75);
    f.rect = { w: Math.max(1, Math.ceil((f.s1 - f.s0) * f.dens - 0.01)) + PAD * 2, h: Math.max(1, Math.ceil((f.r1 - f.r0) * f.dens - 0.01)) + PAD * 2 };
  };
  let area = 0;
  for (const f of loose) { sizeAt(f, 1); area += f.rect.w * f.rect.h; }
  const avail = size * size * 0.84 - (blockRect ? blockRect.w * blockRect.h : 0);
  let scale = Math.min(1.6, Math.sqrt(Math.max(1, avail) / Math.max(1, area)));
  let ok = false;
  for (let tries = 0; tries < 80 && !ok; tries++) {
    const rects: any[] = blockRect ? [blockRect] : [];
    for (const f of loose) { sizeAt(f, scale); rects.push(f.rect); }
    ok = pack(rects, size);
    if (!ok) scale *= 0.965;
  }
  if (block && blockRect) { block.x = blockRect.x + PAD; block.y = blockRect.y + PAD; block.rect = blockRect; }
  // ---- geometry (cloth faces last)
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
  let clothStart = -1;
  const emit = (f: Face) => {
    const base = pos.length / 3;
    const bn = f.mir ? f.seg.bone.replace(/L(\d?)$/, 'R$1') : f.seg.bone;
    const bone = boneIndex[bn] ?? 0;
    f.pts.forEach((p, k) => {
      let U: number, Vv: number;
      if (f.block && block) { U = block.x + (p[0] - block.x0) * block.dens; Vv = block.y + (block.y1 - p[1]) * block.dens; }
      else { const d = sub(p, f.o); U = f.rect.x + PAD + (dot(d, f.U) - f.s0) * f.dens; Vv = f.rect.y + PAD + (f.r1 - dot(d, f.V)) * f.dens; }
      pos.push(p[0], p[1], p[2]);
      const n = f.sn[k];
      nrm.push(n[0], n[1], n[2]);
      uv.push(U / size, Vv / size);
      si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0);
    });
    for (let i = 0; i < f.tris.length; i += 3) idx.push(base + f.tris[i], base + f.tris[i + 1], base + f.tris[i + 2]);
  };
  for (const f of faces) if (!f.seg.cloth) emit(f);
  clothStart = pos.length / 3;
  for (const f of faces) if (f.seg.cloth) emit(f);
  const clothCount = pos.length / 3 - clothStart;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { geometry: g, faces: loose, block, tris: idx.length / 3, size, cloth: [clothStart, clothCount] };
}
