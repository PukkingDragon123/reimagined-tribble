// Screenshot helper: PORT=5101 node tools/shot.mjs "#dev=sail" out.png [waitMs=6000] [w=1600] [h=900] [actions.json]
// Starts (or reuses) a vite dev server on PORT, opens headless Chromium (WebGL via SwiftShader), waits, screenshots.
// Optional actions JSON: [{"key":"Space"},{"wait":500},{"click":[800,450]},{"move":[x,y]},{"down":"KeyW","ms":800},{"shot":"b.png"},{"eval":"js"}]
import { createRequire } from 'node:module';
// ESM ignores NODE_PATH: fall back to CJS resolution (finds the pre-installed /opt/node-tools Playwright).
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [hash = '', out = 'shot.png', waitMs = '6000', w = '1600', h = '900', actionsFile] = process.argv.slice(2);
const port = +(process.env.PORT || 5101);
const url = `http://localhost:${port}/${hash}`;
async function up() { try { const r = await fetch(`http://localhost:${port}/`); return r.ok; } catch { return false; } }
let server = null;
if (!(await up())) {
  server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { env: { ...process.env, NOHMR: '1' }, stdio: 'ignore', detached: true });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`.slice(0, 300)); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + String(e).slice(0, 400)));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(+waitMs);
if (actionsFile) {
  for (const a of JSON.parse(fs.readFileSync(actionsFile, 'utf8'))) {
    if (a.wait) await page.waitForTimeout(a.wait);
    if (a.key) await page.keyboard.press(a.key);
    if (a.down) { await page.keyboard.down(a.down); await page.waitForTimeout(a.ms || 300); await page.keyboard.up(a.down); }
    if (a.move) await page.mouse.move(a.move[0], a.move[1]);
    if (a.click) await page.mouse.click(a.click[0], a.click[1], { button: a.button || 'left' });
    if (a.eval) await page.evaluate(a.eval);
    if (a.shot) await page.screenshot({ path: a.shot, timeout: 240000 });
  }
}
await page.screenshot({ path: out, timeout: 240000 });
const fps = await page.evaluate(() => (window).__fps?.() ?? null).catch(() => null);
console.log(`shot ${out}${fps ? ' fps~' + Math.round(fps) : ''}`);
if (errors.length) console.log(errors.slice(0, 15).join('\n'));
await browser.close();
if (server && !process.env.KEEP) { try { process.kill(-server.pid); } catch {} }
process.exit(0);
