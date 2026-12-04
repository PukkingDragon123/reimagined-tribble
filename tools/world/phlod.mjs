#!/usr/bin/env node
// Poly Haven model -> game-ready GLB for public/models/world/<name>.glb (GFX-WORLD asset pipeline).
//
// Keeps the ORIGINAL Poly Haven PBR material (base colour, OpenGL normal map, ARM = AO/roughness/metalness) at
// <= item.atlas px, and only reduces the geometry: nodes flattened, primitives joined per material, vertices welded,
// then meshoptimizer's simplifier (positions + a little normal weight; UV seams are topological constraints, so
// texture islands never tear) brings it down to the triangle budget. Glass (KHR_materials_transmission) becomes cheap alpha
// blending, the model is centred on x/z with its base at y = 0 (real-world metres), and the GLB is meshopt-compressed
// (load with GLTFLoader.setMeshoptDecoder; gfx/models.ts does). Sizes/tris/credits go to art/world/meta.json.
//
// usage:  cd tools/world && npm i && node phlod.mjs [name ...]          (all items of art/world/models.json)
//         --full (debug: source triangles, <name>_full.glb)  --suffix=_x --w=nx,ny,nz,u,v (debug: weight experiments)
// env:    PH_CACHE=<dir with <id>/<id>_<res>.gltf downloads>  (default art/world/.cache, git-ignored)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, dequantize, flatten, join, weld, prune, meshopt, center, clearNodeTransform, compactPrimitive, getBounds, transformMesh } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'art/world/models.json'), 'utf8'));
const OUT = path.join(ROOT, 'public/models/world');
const META = path.join(ROOT, 'art/world/meta.json');
const CACHE = process.env.PH_CACHE ?? path.join(ROOT, 'art/world/.cache');
const UA = 'saltcrown-world-pipeline/1.0';

function curl(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  execFileSync('curl', ['-sSfL', '-A', UA, '-o', dest, url], { stdio: 'inherit' });
}
const getJson = (url, dest) => { if (!fs.existsSync(dest)) curl(url, dest); return JSON.parse(fs.readFileSync(dest, 'utf8')); };

/** the Poly Haven glTF at res (1k/2k), downloaded once into the cache */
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

/** attribute-aware simplification of every primitive to `ratio` (same ratio everywhere), loosening the error bound
 *  until the whole model fits the budget */
function simplifyTo(meshes, budget, flags = [], weights = null, maxErr = 1) {
  const prims = meshes.flatMap((m) => m.listPrimitives()).filter((p) => p.getMode() === 4 && p.getIndices());
  const T0 = prims.reduce((s, p) => s + p.getIndices().getCount() / 3, 0); if (T0 <= budget) return { err: 0, tris: T0 };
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
  for (const err of [0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.2, 1].filter((e) => e <= maxErr)) {
    const res = data.map((d) => {
      const target = Math.max(3, Math.floor((d.idx.length / 3) * ratio) * 3);
      return (weights ? MeshoptSimplifier.simplifyWithAttributes(d.idx, d.pos, 3, d.attr, 5, weights, null, target, err, flags) : MeshoptSimplifier.simplify(d.idx, d.pos, 3, target, err, flags))[0];
    });
    const t = res.reduce((s, r) => s + r.length / 3, 0); best = { res, err, tris: t };
    if (t <= budget * 1.03) break;
  }
  best.res.forEach((r, i) => { const d = data[i]; d.p.setIndices(d.p.getIndices().clone().setArray(r)); compactPrimitive(d.p); });
  return { err: best.err, tris: best.tris };
}

/** connected components of a primitive (one per leaf card / cluster) */
function cardCount(p) {
  const idx = p.getIndices().getArray(), nv = p.getAttribute('POSITION').getCount(); const par = new Int32Array(nv).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); par[b] = a; par[find(c)] = a; }
  const r = new Set(); for (let t = 0; t < idx.length; t += 3) r.add(find(idx[t])); return r.size;
}
/** alpha-card decimation for leaf primitives (alphaMode MASK): each connected component is one leaf card / leaf
 *  cluster; keep a deterministic subset that fits `budget` and grow every kept card about its centroid by 1/sqrt(f)
 *  (capped) so the canopy keeps its coverage. Returns leaf tris. */
function thinLeaves(prims, budget, maxScale = 1.9) {
  const T0 = prims.reduce((s, p) => s + p.getIndices().getCount() / 3, 0); if (!T0 || T0 <= budget) return T0;
  const f = Math.max(0.04, budget / T0), grow = Math.min(maxScale, 1 / Math.sqrt(f)); let out = 0;
  if (prims.every((p) => { const n = p.getIndices().getCount() / 3; return n / Math.max(1, cardCount(p)) > 40; }) && budget / T0 > 0.15) return T0; // few big leaves: keep them all
  for (const p of prims) {
    const idx = p.getIndices().getArray(), posA = p.getAttribute('POSITION'), pos = Float32Array.from(posA.getArray()); const nv = pos.length / 3;
    const par = new Int32Array(nv).map((_, i) => i); const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); par[b] = a; par[find(c)] = a; }
    const comp = new Map(); for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]); (comp.get(r) ?? comp.set(r, []).get(r)).push(t); }
    const keepIdx = []; let k = 0;
    for (const [, tl] of comp) {
      k++; const h = Math.sin(k * 12.9898 + tl.length * 78.233) * 43758.5453; if ((h - Math.floor(h)) > f) continue;
      const vs = new Set(); for (const t of tl) { vs.add(idx[t]); vs.add(idx[t + 1]); vs.add(idx[t + 2]); }
      let cx = 0, cy = 0, cz = 0; for (const v of vs) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; } cx /= vs.size; cy /= vs.size; cz /= vs.size;
      for (const v of vs) { pos[v * 3] = cx + (pos[v * 3] - cx) * grow; pos[v * 3 + 1] = cy + (pos[v * 3 + 1] - cy) * grow; pos[v * 3 + 2] = cz + (pos[v * 3 + 2] - cz) * grow; }
      for (const t of tl) keepIdx.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    p.setAttribute('POSITION', posA.clone().setArray(pos)); p.setIndices(p.getIndices().clone().setArray(Uint32Array.from(keepIdx))); compactPrimitive(p);
    out += keepIdx.length / 3; console.log(`  leaves: ${comp.size} cards, kept ${Math.round(f * 100)}% x${grow.toFixed(2)} -> ${keepIdx.length / 3} tris`);
  }
  return out;
}

/** downsize every texture wider than px (lanczos, same format) */
async function capTextures(doc, px) {
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage(); if (!img) continue;
    const meta = await sharp(img).metadata(); if ((meta.width ?? 0) <= px && (meta.height ?? 0) <= px) continue;
    const png = t.getMimeType() === 'image/png';
    const out = await sharp(img).resize(px, px, { fit: 'inside', kernel: 'lanczos3' })[png ? 'png' : 'jpeg'](png ? { compressionLevel: 9 } : { quality: 90, mozjpeg: true }).toBuffer();
    t.setImage(new Uint8Array(out));
  }
}

/** Poly Haven alpha-tested plants ship a JPG base colour plus a separate Alpha map: merge them into one RGBA PNG
 *  (colour bled into the cut-away texels so mipmaps never fringe dark) */
async function mergeAlpha(doc, item, res) {
  for (const m of doc.getRoot().listMaterials()) {
    const t = m.getBaseColorTexture(); if (m.getAlphaMode() !== 'MASK' || !t || t.getMimeType() === 'image/png') continue;
    const files = getJson(`https://api.polyhaven.com/files/${item.id}`, path.join(CACHE, item.id, 'files.json'));
    const a = files.Alpha?.[res]?.jpg ?? files.Alpha?.['1k']?.jpg; if (!a) { console.warn(`  ${item.id}: no Alpha map`); continue; }
    const dest = path.join(CACHE, item.id, `alpha_${res}.jpg`); if (!fs.existsSync(dest)) curl(a.url, dest);
    const img = sharp(t.getImage()); const { width: w, height: h } = await img.metadata();
    const rgb = await img.removeAlpha().raw().toBuffer(), al = await sharp(dest).resize(w, h).extractChannel(0).raw().toBuffer();
    const blur = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).blur(6).raw().toBuffer();
    const out = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) { const k = al[i] / 255; for (let c = 0; c < 3; c++) out[i * 4 + c] = k > 0.02 ? rgb[i * 3 + c] : blur[i * 3 + c]; out[i * 4 + 3] = al[i]; }
    t.setImage(new Uint8Array(await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer())).setMimeType('image/png').setURI((t.getURI() || t.getName() || 'leaves').replace(/\.jpe?g$/i, '') + '.png');
    console.log(`  alpha merged into ${m.getName()} (${w}x${h})`);
  }
}

/** glass/transmission -> plain alpha blending (no transmission render pass in three.js) */
function cheapGlass(doc) {
  for (const m of doc.getRoot().listMaterials()) {
    const tr = m.getExtension('KHR_materials_transmission'); if (!tr) continue;
    for (const e of ['KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_ior']) m.setExtension(e, null);
    const c = m.getBaseColorFactor(); m.setBaseColorFactor([c[0], c[1], c[2], 0.28]).setAlphaMode('BLEND').setRoughnessFactor(Math.min(m.getRoughnessFactor(), 0.15));
  }
}

async function run(item, io) {
  const t0 = Date.now(); const res = (item.atlas ?? 1024) > 1024 ? '2k' : '1k';
  // srcFile: a local GLB instead of the Poly Haven download ('lerfolese:<path>' = the owner's Lerfolese repo, env LERFOLESE)
  const src = item.srcFile?.startsWith('lerfolese:') ? path.resolve(process.env.LERFOLESE ?? path.join(ROOT, '../Lerfolese'), item.srcFile.slice(10)) : item.srcFile && path.resolve(ROOT, item.srcFile);
  const doc = await io.read(src ?? source(item.id, res));
  const root = doc.getRoot();
  if (item.alpha) await mergeAlpha(doc, item, res);
  // split: one GLB holding several models as named nodes (they share the set's textures): { "<model>": "<node regex>" }
  const split = item.split ? Object.entries(item.split) : null;
  if (split) for (const n of root.listNodes()) {
    if (!n.getMesh()) continue; const hit = split.find(([, re]) => new RegExp(re).test(n.getName()));
    if (hit) n.setName(hit[0]); else n.setMesh(null);
  }
  if (item.nodes || item.skip) for (const n of root.listNodes()) {
    if (!n.getMesh()) continue; const nm = n.getName();
    const keep = (!item.nodes || item.nodes.some((r) => new RegExp(r).test(nm))) && !(item.skip ?? []).some((r) => new RegExp(r).test(nm));
    if (!keep) n.setMesh(null);
  }
  // rigged sources (e.g. cannon_01): the rest pose is the mesh-space geometry, so drop skins/animations and bake it
  for (const n of root.listNodes()) n.setSkin(null);
  for (const a of root.listAnimations()) a.dispose();
  for (const sk of root.listSkins()) sk.dispose();
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const sem of p.listSemantics()) if (/^(JOINTS|WEIGHTS)_/.test(sem)) p.setAttribute(sem, null);
  // quantized sources (meshopt GLBs, e.g. Lerfolese): float attributes first (clearNodeTransform zeroes int16 normals)
  await doc.transform(dequantize(), dedup(), flatten(), prune());
  for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
  await doc.transform(join({ keepNamed: !!split }), weld(), prune());
  if (split) for (const [nm] of split) {
    const ns = root.listNodes().filter((n) => n.getName() === nm && n.getMesh()); if (ns.length < 2) continue;
    const parent = doc.createNode(nm); root.listScenes()[0].addChild(parent);
    ns.forEach((n, i) => { n.setName(nm + '_part' + i); for (const sc of root.listScenes()) sc.removeChild(n); for (const pn of root.listNodes()) if (pn.listChildren().includes(n)) pn.removeChild(n); parent.addChild(n); });
  }
  if (item.yaw) { const a = (item.yaw * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); for (const m of root.listMeshes()) transformMesh(m, [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); }
  const T0 = tris(doc); const flags = item.lock ? ['LockBorder'] : [], wts = WEIGHTS ?? item.weights ?? [0.3, 0.3, 0.3, 0, 0];
  const groups = split ? split.map(([nm]) => [nm, root.listNodes().filter((n) => (n.getName() === nm || n.getName().startsWith(nm + '_part')) && n.getMesh()).map((n) => n.getMesh())]) : [[item.name, root.listMeshes()]];
  // foliage: leaf cards (MASK) are thinned, not simplified; wood / stems get the rest of the budget
  const isLeaf = (p) => p.getMaterial()?.getAlphaMode() === 'MASK';
  const simp = new Map(groups.map(([nm, ms]) => {
    if (FULL) return [nm, { err: 0, tris: ms.flatMap((m) => m.listPrimitives()).reduce((a, p) => a + p.getIndices().getCount() / 3, 0) }];
    const budget = item.tris ?? 3000; if (!item.leaves) return [nm, simplifyTo(ms, budget, flags, wts)];
    const leafPrims = ms.flatMap((m) => m.listPrimitives()).filter(isLeaf); for (const p of leafPrims) p.getMaterial().setDoubleSided(true);
    const lb = budget * (item.leaves.share ?? 0.7);
    // thin: { "<material regex>": keep } drops whole small components (twig cards) of opaque parts, without growth
    for (const [re, k] of Object.entries(item.leaves.thin ?? {})) { const [keep, grow] = Array.isArray(k) ? k : [k, 1]; const ps = ms.flatMap((m) => m.listPrimitives()).filter((p) => !isLeaf(p) && new RegExp(re).test(p.getMaterial()?.getName() ?? '')); thinLeaves(ps, ps.reduce((a, p) => a + p.getIndices().getCount() / 3, 0) * keep, grow); }
    // bent multi-triangle cards lose their inner subdivision first (UVs stay exact: weights favour uv), then whole cards go
    if (item.leaves.simplify !== false) { const r0 = simplifyTo([{ listPrimitives: () => leafPrims }], lb, [], [0.05, 0.05, 0.05, 1.5, 1.5], item.leaves.err ?? 0.02); console.log(`  leaf cards simplified -> ${r0.tris} tris (err ${r0.err})`); }
    const lt = thinLeaves(leafPrims, lb, item.leaves.maxScale ?? 1.9);
    const solid = ms.map((m) => ({ listPrimitives: () => m.listPrimitives().filter((p) => !isLeaf(p)) }));
    const r = simplifyTo(solid, Math.max(200, budget - lt), flags, wts); return [nm, { err: r.err, tris: r.tris + lt }];
  }));
  cheapGlass(doc);
  await capTextures(doc, item.atlas ?? 1024);
  // single models: centred on x/z, base at y = 0 (split models are centred per node by gfx/models.ts)
  await doc.transform(...(split ? [] : [center({ pivot: 'below' })]), prune(), dedup());
  const sizeOf = (o) => { const b = getBounds(o); return [0, 1, 2].map((k) => +(b.max[k] - b.min[k]).toFixed(4)); };
  const sizes = new Map(groups.map(([nm]) => [nm, split ? sizeOf(root.listNodes().find((n) => n.getName() === nm)) : sizeOf(root.listScenes()[0])]));
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = item.name + (FULL ? '_full' : SUFFIX);
  const out = path.join(OUT, file + '.glb'); await io.write(out, doc);
  const inf = info(item.id);
  const texs = [...new Set(root.listTextures().map((t) => t.getSize()?.join('x')).filter(Boolean))];
  const kb = Math.round(fs.statSync(out).size / 1024);
  const res2 = {};
  for (const [nm] of groups) {
    const sp = simp.get(nm);
    console.log(`ok ${item.id} -> ${file}${split ? '#' + nm : ''}: ${split ? '' : T0 + ' -> '}${sp.tris} tris (err ${sp.err}) size ${sizes.get(nm).join('x')} m tex ${texs.join(',')} ${kb}KB ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    res2[split ? nm : file] = { id: item.id, title: inf.name, authors: Object.keys(inf.authors ?? {}), url: `https://polyhaven.com/a/${item.id}`, license: 'CC0', tris: sp.tris, srcTris: T0, size: sizes.get(nm), tex: texs, kb, ...(split ? { file, node: nm } : {}) };
  }
  return res2;
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const FULL = process.argv.includes('--full');
const arg = (k) => process.argv.find((a) => a.startsWith('--' + k + '='))?.split('=')[1];
const SUFFIX = arg('suffix') ?? '', WEIGHTS = arg('w')?.split(',').map(Number);
const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {};
for (const item of MAN.items) {
  if (want.length && !want.includes(item.name) && !want.includes(item.id)) continue;
  if (item.via === 'lowpix' && !want.includes(item.name)) continue; // converted by src/gfx/props/pipeline/phconv.py
  try { Object.assign(meta, await run(item, io)); } catch (e) { console.error(`FAIL ${item.id} -> ${item.name}: ${e.message}`); }
  // lods: extra GLBs <name><suffix>.glb (split nodes renamed <node><suffix>) with their own budget / leaf growth / atlas
  for (const lod of item.lods ?? []) {
    const li = { ...item, name: item.name + lod.suffix, tris: lod.tris, atlas: lod.atlas ?? item.atlas, leaves: item.leaves && { ...item.leaves, ...(lod.leaves ?? {}) },
      split: item.split && Object.fromEntries(Object.entries(item.split).map(([k, v]) => [k + lod.suffix, v])) };
    try { Object.assign(meta, await run(li, io)); } catch (e) { console.error(`FAIL ${item.id} -> ${li.name}: ${e.message}`); }
  }
  fs.writeFileSync(META, JSON.stringify(meta, null, 1));
}
