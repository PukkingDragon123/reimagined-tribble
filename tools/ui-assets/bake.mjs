// Bakes the UI art from the downloaded sources (run fetch.mjs first) in headless Chromium:
//   materials  -> public/ui/tex/*.webp     (photo textures lit through their normal maps, graded)
//   frames     -> public/ui/frame/*.png    (9-slice mouldings / trims / plates with real bevel lighting)
//   masks      -> public/ui/mask/*.png     (torn / burnt / deckled paper edges)
//   glyphs     -> public/icons/glyph/<finish>/*.png  (game-icons silhouettes struck in brass, enamel, ink)
//   3D renders -> public/ui/spr/*.png, public/icons/item/*.png (Poly Haven models + modelled props, studio lit)
//   prompts    -> public/ui/prompt/**.png  (Xelu's key / pad prompts, CC0)
//   node tools/ui-assets/bake.mjs [filter]      e.g. `node tools/ui-assets/bake.mjs glyph:` to redo the glyphs only
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const filter = process.argv[2] || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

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
await browser.close(); server.close();
