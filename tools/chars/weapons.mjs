#!/usr/bin/env node
// CHARS weapon pipeline: Poly Haven (CC0) hand-weapon models -> game-ready GLBs in public/models/weapons/<name>.glb.
// Same treatment as the world props (tools/world/phlod.mjs): the ORIGINAL Poly Haven PBR set (base colour, normal,
// ARM) capped at `atlas` px, nodes flattened and joined per material, meshoptimizer seam-aware simplification to the
// triangle budget, meshopt compression. Each weapon is re-oriented to the hand convention src/chars/weapons.ts expects:
// the length along +X with the GRIP END at -X, the edge / muzzle / striking face toward +Y, centred on its bounds.
// Credits go to art/chars/weapons.json (copied into CREDITS.md).
//   cd tools/chars && node weapons.mjs [name ...] [--probe]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, weld, prune, meshopt, center, clearNodeTransform, compactPrimitive, getBounds, transformMesh } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'public/models/weapons');
const META = path.join(ROOT, 'art/chars/weapons.json');
const CACHE = process.env.PH_CACHE ?? path.join(ROOT, 'art/world/.cache');
const UA = 'saltcrown-chars-pipeline/1.0';
// rot: Euler degrees (applied X, then Y, then Z) turning the source so the length runs along X with the grip at -X
const ITEMS = [
  { id: 'wooden_handle_saber', name: 'cutlass', tris: 1400, atlas: 1024, rot: [-90, -90, 0] },
  { id: 'fish_knife', name: 'knife', tris: 700, atlas: 512, rot: [0, 0, -90] },
  { id: 'pipe_wrench', name: 'wrench', tris: 1600, atlas: 1024, rot: [0, 0, -90] },
  { id: 'brass_pan_01', name: 'pan', tris: 1200, atlas: 1024, rot: [0, 90, 0] },
];

function curl(url, dest) { fs.mkdirSync(path.dirname(dest), { recursive: true }); execFileSync('curl', ['-sSfL', '-A', UA, '-o', dest, url], { stdio: 'inherit' }); }
const getJson = (url, dest) => { if (!fs.existsSync(dest)) curl(url, dest); return JSON.parse(fs.readFileSync(dest, 'utf8')); };
function source(id, res) {
  const dir = path.join(CACHE, id), gltf = path.join(dir, `${id}_${res}.gltf`);
  if (fs.existsSync(gltf)) return gltf;
  const files = getJson(`https://api.polyhaven.com/files/${id}`, path.join(dir, 'files.json'));
  const g = files.gltf?.[res]?.gltf ?? files.gltf?.['1k']?.gltf;
  if (!g) throw new Error(`${id}: no glTF download`);
  for (const [rel, inc] of Object.entries(g.include ?? {})) if (!fs.existsSync(path.join(dir, rel))) curl(inc.url, path.join(dir, rel));
  curl(g.url, gltf);
  return gltf;
}
const info = (id) => getJson(`https://api.polyhaven.com/info/${id}`, path.join(CACHE, id, 'info.json'));
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);

function simplifyTo(meshes, budget) {
  const prims = meshes.flatMap((m) => m.listPrimitives()).filter((p) => p.getMode() === 4 && p.getIndices());
  const T0 = prims.reduce((s, p) => s + p.getIndices().getCount() / 3, 0); if (T0 <= budget) return { err: 0, tris: T0 };
  const W = [0.3, 0.3, 0.3, 0, 0];
  const data = prims.map((p) => {
    const pos = Float32Array.from(p.getAttribute('POSITION').getArray());
    const nrm = p.getAttribute('NORMAL'), uv = p.getAttribute('TEXCOORD_0'); const n = pos.length / 3;
    const attr = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      if (nrm) { const a = nrm.getElement(i, [0, 0, 0]); attr[i * 5] = a[0]; attr[i * 5 + 1] = a[1]; attr[i * 5 + 2] = a[2]; }
      if (uv) { const a = uv.getElement(i, [0, 0]); attr[i * 5 + 3] = a[0]; attr[i * 5 + 4] = a[1]; }
    }
    return { p, pos, attr, idx: Uint32Array.from(p.getIndices().getArray()) };
  });
  const ratio = budget / T0; let best = null;
  for (const err of [0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.2, 1]) {
    const res = data.map((d) => MeshoptSimplifier.simplifyWithAttributes(d.idx, d.pos, 3, d.attr, 5, W, null, Math.max(3, Math.floor((d.idx.length / 3) * ratio) * 3), err, [])[0]);
    const t = res.reduce((s, r) => s + r.length / 3, 0); best = { res, err, tris: t };
    if (t <= budget * 1.03) break;
  }
  best.res.forEach((r, i) => { const d = data[i]; d.p.setIndices(d.p.getIndices().clone().setArray(r)); compactPrimitive(d.p); });
  return { err: best.err, tris: best.tris };
}
async function capTextures(doc, px) {
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage(); if (!img) continue;
    const meta = await sharp(img).metadata(); if ((meta.width ?? 0) <= px && (meta.height ?? 0) <= px) continue;
    const png = t.getMimeType() === 'image/png';
    const out = await sharp(img).resize(px, px, { fit: 'inside', kernel: 'lanczos3' })[png ? 'png' : 'jpeg'](png ? { compressionLevel: 9 } : { quality: 90, mozjpeg: true }).toBuffer();
    t.setImage(new Uint8Array(out));
  }
}
const rotM = (deg) => {
  const [a, b, c] = deg.map((d) => (d * Math.PI) / 180);
  const X = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1];
  const Y = [Math.cos(b), 0, -Math.sin(b), 0, 0, 1, 0, 0, Math.sin(b), 0, Math.cos(b), 0, 0, 0, 0, 1];
  const Z = [Math.cos(c), Math.sin(c), 0, 0, -Math.sin(c), Math.cos(c), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const mul = (A, B) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += A[k * 4 + i] * B[j * 4 + k]; return o; };
  return mul(Z, mul(Y, X));
};
/** per material: centroid + bounds (to see which end the grip is) */
function probe(doc) {
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const a = p.getAttribute('POSITION'); const n = a.getCount(); const c = [0, 0, 0], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) { const v = a.getElement(i, [0, 0, 0]); for (let k = 0; k < 3; k++) { c[k] += v[k] / n; lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } }
    console.log(`  ${m.getName()} / ${p.getMaterial()?.getName()}: centroid ${c.map((x) => x.toFixed(3))} min ${lo.map((x) => x.toFixed(3))} max ${hi.map((x) => x.toFixed(3))}`);
  }
}

async function run(item, io, isProbe) {
  const doc = await io.read(source(item.id, '1k'));
  const root = doc.getRoot();
  for (const n of root.listNodes()) n.setSkin(null);
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(dedup(), flatten(), prune());
  for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
  await doc.transform(join(), weld(), prune());
  if (item.rot) for (const m of root.listMeshes()) transformMesh(m, rotM(item.rot));
  if (isProbe) { console.log(item.name, 'bounds', JSON.stringify(getBounds(root.listScenes()[0]))); probe(doc); return {}; }
  const T0 = tris(doc);
  const sp = simplifyTo(root.listMeshes(), item.tris);
  await capTextures(doc, item.atlas);
  await doc.transform(center({ pivot: 'center' }), prune(), dedup());
  const b = getBounds(root.listScenes()[0]); const size = [0, 1, 2].map((k) => +(b.max[k] - b.min[k]).toFixed(4));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(OUT, { recursive: true });
  const out = path.join(OUT, item.name + '.glb'); await io.write(out, doc);
  const inf = info(item.id); const kb = Math.round(fs.statSync(out).size / 1024);
  const texs = [...new Set(root.listTextures().map((t) => t.getSize()?.join('x')).filter(Boolean))];
  console.log(`ok ${item.id} -> ${item.name}: ${T0} -> ${sp.tris} tris, size ${size.join('x')} m, tex ${texs.join(',')}, ${kb}KB`);
  return { [item.name]: { id: item.id, title: inf.name, authors: Object.keys(inf.authors ?? {}), url: `https://polyhaven.com/a/${item.id}`, license: 'CC0', tris: sp.tris, srcTris: T0, size, tex: texs, kb } };
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const isProbe = process.argv.includes('--probe');
const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {};
for (const item of ITEMS) {
  if (want.length && !want.includes(item.name)) continue;
  try { Object.assign(meta, await run(item, io, isProbe)); } catch (e) { console.error(`FAIL ${item.id}: ${e.message}`); }
}
if (!isProbe) { fs.mkdirSync(path.dirname(META), { recursive: true }); fs.writeFileSync(META, JSON.stringify(meta, null, 1)); }
