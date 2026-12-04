// The bake page (served by Vite so it shares the game's studio and model code). Jobs return files as
// { path, data (dataURL) | text } relative to the repo root; tools/ui-assets/bake.mjs writes them.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
// @ts-ignore plain JS module
import { MAT_JOBS } from './mat.js';
// @ts-ignore plain JS module
import { GLYPHS, DERIVED, PH_MODELS } from '../manifest.mjs';
import { bake } from '../../../src/ui/studio';
// @ts-ignore plain JS module
import { canvas, alphaOf, blur, downTo, fbm, smooth } from './img.js';
import { build, ITEM_DEFS, HW_DEFS, PROMPT_DEFS, setModelSource, glyphShapes, glyphDef } from '../../../src/ui/models';

type Out = { path: string; data?: string; text?: string };
const CACHE = '/tools/ui-assets/.cache/';
setModelSource((id) => (id.startsWith('lerf:') ? `${CACHE}lerf/${id.slice(5)}.glb` : `${CACHE}models/${id}/${id}.gltf`));
const png = (path: string, c: HTMLCanvasElement): Out => ({ path, data: c.toDataURL('image/png') });
const JOBS: Record<string, () => Promise<Out[]>> = { ...(MAT_JOBS as Record<string, () => Promise<Out[]>>) };
const SIZES = [64, 128, 256];
const DER = DERIVED as Record<string, { from: string; d: string; rot: number }>;
const GLYPH_LIST = [...Object.keys(GLYPHS), ...Object.keys(DER)];

// game-icons silhouettes, shipped for the runtime (background square stripped)
JOBS['glyph:copy'] = async () => {
  const outs: Out[] = [];
  for (const name of Object.keys(GLYPHS)) {
    const t = await (await fetch(`${CACHE}gi/${name}.svg`)).text();
    outs.push({ path: `public/ui/glyph/${name}.svg`, text: t.replace(/<path d="M0 0h512v512H0z"\/>/, '').replace(/fill="#fff"/g, 'fill="#000"') });
  }
  for (const [name, g] of Object.entries(DER)) outs.push({ path: `public/ui/glyph/${name}.svg`, text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="#000"${g.rot ? ` transform="rotate(${g.rot} 256 256)"` : ''} d="${g.d}"/></svg>` });
  return outs;
};
// the icon catalogue: every model photographed by the studio at 64 / 128 / 256 device px
const shots = async (name: string, dir: string, sizes = SIZES): Promise<Out[]> => {
  const o = dir === 'glyph/' ? await buildGlyph(name) : await build(name); if (!o) throw new Error('no model for ' + name);
  return sizes.map((s) => png(`public/icons/${dir}${name}-${s}.png`, bake(o, s, s)));
};
for (const n of Object.keys(ITEM_DEFS)) JOBS['icon:item:' + n] = () => shots(n, 'item/');
for (const n of GLYPH_LIST) JOBS['icon:glyph:' + n] = () => shots(n, 'glyph/');
for (const n of Object.keys(HW_DEFS)) JOBS['icon:hw:' + n] = () => shots(n, 'hw/', [32, 64, 128]);
// input prompts (pad buttons, mouse, typewriter keys): stills 48 / 96 device px tall, wide ones twice as wide
for (const [n, d] of Object.entries(PROMPT_DEFS)) JOBS['icon:prompt:' + n] = async () => {
  const o = await build(n); if (!o) throw new Error('no model for ' + n); const k = d.aspect ?? 1;
  return [48, 96].map((s) => png(`public/icons/prompt/${n}-${s}.png`, bake(o, Math.round(s * k), s)));
};
// ink stamps (glyphs printed on paper): drawn 4x supersampled, inked with uneven press (soft low-frequency pressure +
// fine paper tooth), ink pooling at the edges and a faint bleed halo, then downsampled
for (const n of GLYPH_LIST) JOBS['icon:ink:' + n] = async () => {
  const svg = await (await fetch(`/ui/glyph/${n}.svg`)).text(); const outs: Out[] = [];
  const im = new Image(); im.src = 'data:image/svg+xml;base64,' + btoa(svg.replace(/fill="#000"/g, 'fill="#fff"')); await im.decode();
  const seed = [...n].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) & 0xffff;
  for (const s of [64, 128]) {
    const S = s * 4; const c = canvas(S, S); const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(im, S * 0.06, S * 0.06, S * 0.88, S * 0.88);
    const A = alphaOf(c); const halo = alphaOf(blur(c, S / 90)); const inner = alphaOf(blur(c, S / 60));
    const d = g.getImageData(0, 0, S, S); const D = d.data; const k = 1 / S;
    for (let i = 0; i < S * S; i++) {
      const x = i % S, y = (i / S) | 0; const a = A[i], h = halo[i];
      if (a <= 0 && h <= 0.01) { D[i * 4 + 3] = 0; continue; }
      const press = fbm(x * k * 5, y * k * 5, seed, 3);                         // uneven pressure across the stamp
      const tooth = fbm(x * k * 70, y * k * 70, seed + 9, 2);                   // paper tooth that skips ink
      const edge = Math.max(0, a - inner[i]);                                     // ink pools at the rim of each shape
      let cov = a * smooth(0.18, 0.62, press * 0.9 + 0.35 - (tooth - 0.5) * 0.55) + edge * 0.9;
      cov = Math.min(1, Math.max(cov, h * 0.16));                                 // faint bleed into the paper
      D[i * 4] = 40; D[i * 4 + 1] = 22; D[i * 4 + 2] = 14; D[i * 4 + 3] = Math.round(255 * Math.min(1, cov) * 0.94);
    }
    g.putImageData(d, 0, 0); outs.push(png(`public/icons/ink/${n}-${s}.png`, downTo(c, s, s)));
  }
  return outs;
};
// the pointer: the game-icons arrow cursor cast in brass, shot nearly frontally (-hot: brighter); hot spots from the alpha
JOBS['icon:cursor'] = async () => {
  const outs: Out[] = []; const hot: Record<string, [number, number]> = {};
  for (const [tag, exp] of [['', 1], ['-hot', 1.4]] as [string, number][]) for (const s of [32, 48, 64, 96]) {
    const o = await buildGlyph('cursor'); if (!o) throw new Error('no cursor glyph');
    o.userData.iconPose = { yaw: 0.14, pitch: 0.1, roll: 0, fill: 0.9, dx: 0.02, dy: -0.02, shadow: 0.75, ao: 0.4, rim: 0.6, key: 1.15, exposure: exp };
    const c = bake(o, s, s); outs.push(png(`public/ui/cursor/pointer${tag}-${s}.png`, c));
    if (tag) continue;
    const d = c.getContext('2d')!.getImageData(0, 0, s, s).data; let best: [number, number] = [0, 0], bs = 1e9;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (d[(y * s + x) * 4 + 3] > 140 && x + y * 1.2 < bs) { bs = x + y * 1.2; best = [x, y]; }
    hot[s] = best;
  }
  outs.push({ path: 'src/ui/gen/cursor.ts', text: `// GENERATED by tools/ui-assets/bake.mjs (icon:cursor): the pointer's hot spot per still size (device px)\nexport const CURSOR_HOT: Record<number, [number, number]> = ${JSON.stringify(hot)};\n` });
  return outs;
};
// the catalogue list the runtime reads
JOBS['icon:list'] = async () => [{ path: 'src/ui/gen/iconList.ts', text: '// GENERATED by tools/ui-assets/bake.mjs (icon:list): what public/icons holds.\n'
  + `export const ITEM_ICONS = ${JSON.stringify(Object.keys(ITEM_DEFS))} as const;\n`
  + `export const GLYPH_ICONS = ${JSON.stringify(GLYPH_LIST)} as const;\n`
  + `export const HW_SPRITES = ${JSON.stringify(Object.keys(HW_DEFS))} as const;\n`
  + `export const PROMPT_ICONS = ${JSON.stringify(Object.keys(PROMPT_DEFS))} as const;\n`
  + `export const PROMPT_WIDE = ${JSON.stringify(Object.keys(PROMPT_DEFS).filter((n) => (PROMPT_DEFS[n].aspect ?? 1) > 1))} as const;\n` }];
// runtime models re-exported small (textures capped at 512) for the live UI objects
const toGlb = async (src: string, path: string): Promise<Out[]> => {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(src);
  g.scene.traverse((n) => { const m = (n as any).material; if (!m) return; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].userData.mimeType = 'image/jpeg'; });
  const buf = await new GLTFExporter().parseAsync(g.scene, { binary: true, maxTextureSize: 512 }) as ArrayBuffer;
  let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return [{ path, data: 'data:model/gltf-binary;base64,' + btoa(bin) }];
};
JOBS['mdl:compass'] = () => toGlb(`${CACHE}models/seadogs_compass/seadogs_compass.gltf`, 'public/ui/models/compass.glb');
JOBS['mdl:lantern'] = () => toGlb(`${CACHE}models/Lantern_01/Lantern_01.gltf`, 'public/ui/models/lantern.glb');
JOBS['mdl:chest'] = () => toGlb('/models/world/chest.glb', 'public/ui/models/chest.glb');
void glyphShapes;
// previews of the runtime UI models (not shipped)
for (const id of ['anchor', 'lantern', 'compass', 'w/chest', 'w/pocket_watch', 'w/magnifier', 'w/goblets', 'w/lifebuoy', 'w/bottles', 'w/conch', 'w/candlestick']) JOBS['preview:ui-' + id.replace('w/', 'w-')] = async () => {
  const { normalize } = await import('../../../src/ui/models'); const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(id.startsWith('w/') ? `/models/world/${id.slice(2)}.glb` : `/ui/models/${id}.glb`);
  const o = normalize(g.scene); const b = new (await import('three')).Box3().setFromObject(o); console.log(id, JSON.stringify(b.min), JSON.stringify(b.max));
  let n = 0; o.traverse((m) => { if ((m as any).isMesh) { n++; console.log('  mesh', m.name, (m as any).material?.name, (m as any).geometry?.attributes?.position?.count); } });
  return [png(`tools/ui-assets/.cache/preview/ui-${id.replace('w/', 'w-')}.png`, bake(o, 256, 256, { yaw: 0.5, pitch: 0.35 }))];
};
// the compass needle from straight above (which arm is north?)
JOBS['preview:ui-needle'] = async () => {
  const { normalize } = await import('../../../src/ui/models'); const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/ui/models/compass.glb');
  const o = normalize(g.scene); o.traverse((m) => { if (/lid/i.test(m.name)) m.visible = false; if (/needle/i.test(m.name)) m.rotation.y += 3 * Math.PI / 4; });
  return [png('tools/ui-assets/.cache/preview/ui-needle.png', bake(o, 768, 768, { yaw: 0, pitch: Math.PI / 2 - 0.01, fill: 1.6, shadow: 0, ao: 0 }))];
};
// previews of the cached source models (not shipped): tools/ui-assets/.cache/preview/<id>.png
for (const id of PH_MODELS as string[]) JOBS['preview:' + id] = async () => {
  const { glb, normalize } = await import('../../../src/ui/models'); const o = await glb(id); if (!o) throw new Error('no model ' + id);
  return [png(`tools/ui-assets/.cache/preview/${id}.png`, bake(normalize(o), 256, 256, { yaw: 0.5, pitch: 0.35 }))];
};
async function buildGlyph(name: string) { const d = glyphDef(name); const o = await d.build(); if (o && d.pose) o.userData.iconPose = d.pose; return o; }

(window as any).listJobs = () => Object.keys(JOBS);
(window as any).runJob = async (id: string) => JOBS[id]();
(window as any).bakeReady = true;
document.getElementById('log')!.textContent = Object.keys(JOBS).length + ' jobs';
