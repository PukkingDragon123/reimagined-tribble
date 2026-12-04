// Bakes the UI art from the downloaded sources (run fetch.mjs first) in headless Chromium. The page
// (page/bake.html + bake.ts) is served by Vite so it shares the game's src/ui/studio.ts + src/ui/models.ts.
//   mat:<k>         -> public/ui/tex/<k>.webp       full-res CC0 photo textures (1k), lit through their normal maps
//   frame:/plate:   -> public/ui/frame/*.png        9-slice mouldings / trims / plates with real bevel lighting (2x)
//   mask:           -> public/ui/mask/*.png         torn / burnt / deckled paper edges
//   pbr:<k>         -> public/ui/pbr/<k>/*.jpg      PBR map sets for the studio + live UI models
//   glyph:copy      -> public/ui/glyph/*.svg        game-icons silhouettes (CC BY 3.0) + derived arrows / minus
//   icon:item:<n>   -> public/icons/item/<n>-{64,128,256}.png   studio-photographed PBR models
//   icon:glyph:<n>  -> public/icons/glyph/<n>-{64,128,256}.png  glyphs cast as brass reliefs
//   icon:ink:<n>    -> public/icons/ink/<n>-{64,128}.png        glyphs printed as ink stamps (paper UI)
//   icon:hw:<n>     -> public/icons/hw/<n>-{32,64,128}.png      UI hardware (screws, rivets, seal...) shot top-down
//   icon:list       -> src/ui/gen/iconList.ts       the catalogue the runtime reads
//   mdl:<n>         -> public/ui/models/<n>.glb     small runtime copies of models for the live 3D UI objects
//   node tools/ui-assets/bake.mjs [filter]      e.g. `node tools/ui-assets/bake.mjs icon:glyph:` redoes the glyph reliefs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const filter = process.argv[2] || '';

// Vite serves the page, so it can import the game's TypeScript (src/ui/studio.ts, src/ui/models.ts)
const { createServer } = await import('vite');
const vite = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
await vite.listen();
const port = vite.httpServer.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/node-tools/node_modules/playwright/index.mjs'));
// plain file copies (models taken as they are)
const COPIES = [
  ['/tmp/claude-0/s/822644595756/scratchpad/repos/Lerfolese/assets/models/lantern_01.glb', 'public/ui/models/lantern.glb'],
  ['public/models/world/anchor.glb', 'public/ui/models/anchor.glb'],
  // float icons (Poly Haven CC0 models, decimated with 512 PBR sets in GFX-WORLD)
  ['public/models/world/pocket_watch.glb', 'public/ui/models/pocket_watch.glb'],
  ['public/models/world/magnifier.glb', 'public/ui/models/magnifier.glb'],
  ['public/models/world/goblets.glb', 'public/ui/models/goblets.glb'],
  ['public/models/world/lifebuoy.glb', 'public/ui/models/lifebuoy.glb'],
];
if (!filter || 'copy'.startsWith(filter) || filter.startsWith('copy')) for (const [a, b] of COPIES) { const src = path.isAbsolute(a) ? a : path.join(ROOT, a); if (fs.existsSync(src)) { fs.mkdirSync(path.dirname(path.join(ROOT, b)), { recursive: true }); fs.copyFileSync(src, path.join(ROOT, b)); console.log('  copy', b); } }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver|swiftshader/i.test(t)) console.log('  [page]', t.slice(0, 300)); });
page.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 500)));
await page.goto(`http://127.0.0.1:${port}/tools/ui-assets/page/bake.html`);
await page.waitForFunction(() => window.bakeReady === true, null, { timeout: 120000 });

const jobs = (await page.evaluate(() => window.listJobs())).filter((j) => j.startsWith(filter) || (filter && j.includes(filter)));
console.log(`${jobs.length} jobs`);
let n = 0;
for (const id of jobs) {
  const t0 = Date.now();
  try {
    const outs = await page.evaluate((j) => window.runJob(j), id);
    for (const o of outs) {
      const file = path.join(ROOT, o.path); fs.mkdirSync(path.dirname(file), { recursive: true });
      if (o.text != null) fs.writeFileSync(file, o.text);
      else fs.writeFileSync(file, Buffer.from(o.data.slice(o.data.indexOf(',') + 1), 'base64'));
    }
    n++; console.log(`  ${id}  (${outs.length} file${outs.length === 1 ? '' : 's'}, ${Date.now() - t0} ms)`);
  } catch (e) { console.log(`  FAILED ${id}: ${String(e).slice(0, 400)}`); }
}
console.log(`baked ${n}/${jobs.length}`);
await browser.close(); await vite.close();
