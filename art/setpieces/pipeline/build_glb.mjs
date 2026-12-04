#!/usr/bin/env node
// SETPIECES GLB pipeline: Poly Haven model -> public/models/setpieces/<file>.glb with every listed node kept as its own
// named node (LOD0) + '<name>__lod1'. Original PH PBR textures capped at item.atlas px; geometry reduced with
// meshoptimizer's attribute-aware simplifier (UV seams locked), meshopt-compressed (GLTFLoader.setMeshoptDecoder).
// Node transforms are baked: vertices stay in the source scene's space (metres, +Y up); the runtime centres per node.
// usage: node art/setpieces/pipeline/build_glb.mjs [file ...]       manifest: art/setpieces/glb.json
// deps:  ./node_modules -> tools/world/node_modules (gltf-transform, meshoptimizer, sharp)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, weld, prune, meshopt, clearNodeTransform, compactPrimitive, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const MAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'art/setpieces/glb.json'), 'utf8'));
const OUT = path.join(ROOT, 'public/models/setpieces');
const META = path.join(ROOT, 'art/setpieces/glb_meta.json');
const CACHE = path.join(ROOT, 'art/setpieces/.cache');

const primTris = (p) => (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
const meshTris = (m) => m.listPrimitives().reduce((s, p) => s + primTris(p), 0);

function simplifyMesh(mesh, budget) {
  const prims = mesh.listPrimitives().filter((p) => p.getMode() === 4 && p.getIndices());
  const T0 = prims.reduce((s, p) => s + primTris(p), 0); if (!budget || T0 <= budget) return { err: 0, tris: T0 };
  const data = prims.map((p) => {
    const pos = Float32Array.from(p.getAttribute('POSITION').getArray());
    const nrm = p.getAttribute('NORMAL'), uv = p.getAttribute('TEXCOORD_0'); const n = pos.length / 3;
    const attr = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      if (nrm) { const a = nrm.getElement(i, [0, 0, 0]); attr.set(a, i * 5); }
      if (uv) { const a = uv.getElement(i, [0, 0]); attr[i * 5 + 3] = a[0]; attr[i * 5 + 4] = a[1]; }
    }
    return { p, pos, attr, idx: Uint32Array.from(p.getIndices().getArray()) };
  });
  const ratio = budget / T0; let best = null;
  for (const err of [0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.2, 1]) {
    const res = data.map((d) => {
      const target = Math.max(3, Math.floor((d.idx.length / 3) * ratio) * 3);
      return MeshoptSimplifier.simplifyWithAttributes(d.idx, d.pos, 3, d.attr, 5, [0.4, 0.4, 0.4, 0.6, 0.6], null, target, err, [])[0];
    });
    const t = res.reduce((s, r) => s + r.length / 3, 0); best = { res, err, tris: t };
    if (t <= budget * 1.03) break;
  }
  best.res.forEach((r, i) => { const d = data[i]; d.p.setIndices(d.p.getIndices().clone().setArray(r)); compactPrimitive(d.p); });
  return { err: best.err, tris: best.tris };
}

async function capTextures(doc, px) {
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage(); if (!img) continue;
    const meta = await sharp(img).metadata(); const big = (meta.width ?? 0) > px || (meta.height ?? 0) > px;
    const png = t.getMimeType() === 'image/png';
    if (!big && (png || img.byteLength < 900 * 1024)) continue;   // small enough: keep the source bytes
    let s = sharp(img); if (big) s = s.resize(px, px, { fit: 'inside', kernel: 'lanczos3' });
    const out = await s[png ? 'png' : 'jpeg'](png ? { compressionLevel: 9 } : { quality: 84, mozjpeg: true }).toBuffer();
    t.setImage(new Uint8Array(out));
  }
}

async function run(item, io) {
  const t0 = Date.now();
  const src = path.join(CACHE, item.id, `${item.id}_${item.res ?? '2k'}.gltf`);
  const doc = await io.read(src); const root = doc.getRoot();
  const entries = Object.entries(item.nodes);
  for (const n of root.listNodes()) {
    if (!n.getMesh()) continue; const hit = entries.find(([, re]) => new RegExp(re).test(n.getName()));
    if (hit) n.setName(hit[0]); else n.setMesh(null);
  }
  for (const n of root.listNodes()) n.setSkin(null);
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(dedup(), flatten(), prune());
  for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
  await doc.transform(join({ keepNamed: true }), weld(), prune());
  const scene = root.listScenes()[0]; const res = {};
  const lodK = item.lod1 ?? 0.4;
  for (const [name] of entries) {
    const node = root.listNodes().find((n) => n.getName() === name && n.getMesh()); if (!node) { console.warn('missing node', name); continue; }
    const mesh = node.getMesh(); mesh.setName(name);
    const T0 = meshTris(mesh);
    // LOD1 = a clone of the (source) mesh simplified further
    const m1 = mesh.clone(); m1.setName(name + '__lod1');
    const n1 = doc.createNode(name + '__lod1').setMesh(m1); scene.addChild(n1);
    const s0 = simplifyMesh(mesh, item.tris?.[name] ?? 0);
    const s1 = simplifyMesh(m1, Math.round(s0.tris * lodK));
    const b = getBounds(node);
    res[name] = { file: item.file, id: item.id, srcTris: T0, tris: s0.tris, tris1: s1.tris, err: s0.err,
      min: b.min.map((v) => +v.toFixed(3)), max: b.max.map((v) => +v.toFixed(3)), mats: mesh.listPrimitives().map((p) => p.getMaterial()?.getName()) };
    console.log(`  ${name}: ${T0} -> ${s0.tris} / lod1 ${s1.tris} tris  size ${b.max.map((v, k) => (v - b.min[k]).toFixed(2)).join('x')}`);
  }
  // glass -> alpha blend
  for (const m of root.listMaterials()) {
    if (!m.getExtension('KHR_materials_transmission')) continue;
    for (const e of ['KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_ior']) m.setExtension(e, null);
    const c = m.getBaseColorFactor(); m.setBaseColorFactor([c[0], c[1], c[2], 0.3]).setAlphaMode('BLEND');
  }
  await capTextures(doc, item.atlas ?? 1024);
  await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(OUT, { recursive: true });
  const out = path.join(OUT, item.file + '.glb'); await io.write(out, doc);
  console.log(`ok ${item.id} -> ${item.file}.glb ${Math.round(fs.statSync(out).size / 1024)}KB ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return res;
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const want = process.argv.slice(2);
const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {};
for (const item of MAN.items) {
  if (want.length && !want.includes(item.file) && !want.includes(item.id)) continue;
  try { Object.assign(meta, await run(item, io)); } catch (e) { console.error(`FAIL ${item.id}: ${e.stack}`); }
  fs.writeFileSync(META, JSON.stringify(meta, null, 1));
}
