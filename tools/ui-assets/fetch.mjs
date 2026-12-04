// Downloads the CC0 / CC BY sources the UI art is baked from into tools/ui-assets/.cache (not shipped):
//   Poly Haven textures (1k albedo + GL normal + roughness) and models (1k glTF), ambientCG materials (1K-JPG),
//   game-icons.net silhouettes (CC BY 3.0, authors credited in CREDITS.md) and Xelu's controller / key prompts (CC0).
//   node tools/ui-assets/fetch.mjs            (skips files that are already there)
// Then: node tools/ui-assets/bake.mjs  ->  public/ui/** and public/icons/**
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PH_TEXTURES, PH_MODELS, ACG, GLYPHS } from './manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache');
const mk = (d) => fs.mkdirSync(d, { recursive: true });
const UA = { 'User-Agent': 'ui-asset-fetch/1.0' };

async function get(url, out) {
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return false;
  mk(path.dirname(out));
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      return true;
    } catch (e) { if (i === 2) throw e; await new Promise((res) => setTimeout(res, 1500)); }
  }
}
const json = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };
const pool = async (items, n, fn) => { const q = items.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); };

// ---------------------------------------------------------------- Poly Haven textures
async function phTexture(id) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const pick = { diff: f.Diffuse, nor: f.nor_gl, rough: f.Rough, ao: f.AO, disp: f.Displacement };
  for (const [k, v] of Object.entries(pick)) {
    const u = v?.['1k']?.jpg?.url; if (!u) continue;
    if (await get(u, path.join(CACHE, 'ph', id, `${k}.jpg`))) console.log('  ph', id, k);
  }
}
// ---------------------------------------------------------------- Poly Haven models (glTF + its textures)
async function phModel(id) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const g = f.gltf?.['1k']?.gltf; if (!g) { console.warn('  no gltf for', id); return; }
  const dir = path.join(CACHE, 'models', id);
  if (await get(g.url, path.join(dir, `${id}.gltf`))) console.log('  model', id);
  for (const [rel, inc] of Object.entries(g.include || {})) await get(inc.url, path.join(dir, rel));
}
// ---------------------------------------------------------------- ambientCG (zip of maps)
async function acg(id) {
  const dir = path.join(CACHE, 'acg', id);
  if (fs.existsSync(path.join(dir, 'diff.jpg'))) return;
  const zip = path.join(CACHE, 'acg', `${id}.zip`);
  await get(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`, zip);
  mk(dir);
  try { execFileSync('unzip', ['-o', '-q', zip, '-d', dir]); }
  catch { execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir]); }
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/_(Color|NormalGL|Roughness|Metalness|AmbientOcclusion|Displacement)\.jpg$/); if (!m) continue;
    const k = { Color: 'diff', NormalGL: 'nor', Roughness: 'rough', Metalness: 'metal', AmbientOcclusion: 'ao', Displacement: 'disp' }[m[1]];
    fs.renameSync(path.join(dir, f), path.join(dir, `${k}.jpg`));
  }
  console.log('  acg', id);
}
// ---------------------------------------------------------------- game-icons.net silhouettes
async function glyph([name, src]) {
  const out = path.join(CACHE, 'gi', `${name}.svg`);
  if (await get(`https://raw.githubusercontent.com/game-icons/icons/master/${src}.svg`, out)) console.log('  glyph', name, '<-', src);
}
// ---------------------------------------------------------------- Xelu prompts
async function xelu() {
  const dir = path.join(CACHE, 'xelu');
  if (fs.existsSync(path.join(dir, 'Readme.txt'))) return;
  const zip = path.join(CACHE, 'xelu.zip');
  await get('https://thoseawesomeguys.com/prompts/Xelu_Free_Controller&Key_Prompts.zip', zip);
  mk(dir); execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  console.log('  xelu prompts');
}

mk(CACHE);
console.log('textures'); await pool(PH_TEXTURES, 4, phTexture);
console.log('ambientCG'); await pool(ACG, 3, acg);
console.log('models'); await pool(PH_MODELS, 3, phModel);
console.log('glyphs'); await pool(Object.entries(GLYPHS), 8, glyph);
console.log('prompts'); await xelu();
console.log('done ->', CACHE);
