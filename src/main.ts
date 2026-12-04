// Boot: engine, input, audio, UI root, modes. Dev deep-link: #dev=<mode>&k=v
import './ui'; // installs theme + kit CSS, textures, transitions, toasts
import { installPortraits } from './game/portraits';
import { installStyle } from './gfx/style';
import { engine } from './core/engine';
import { input } from './core/input';
import { audio } from './core/audio';
import { modes } from './core/modes';
import { settings } from './core/settings';
import { registerModes } from './scenes';

async function boot() {
  const app = document.getElementById('app')!;
  engine.init(app);
  input.init();
  audio.init();
  engine.onUpdate((dt, realDt) => { input.update(realDt); modes.update(dt, realDt); input.endFrame(); });
  (window as any).__fps = () => engine.fps;
  (window as any).__modes = modes;
  (window as any).__engine = engine;
  registerModes();
  installPortraits();
  if (!/[#&]nostyle=1/.test(location.hash)) installStyle(engine); // the Saltcrown look (gfx/style.ts); #...&nostyle=1 = A/B off
  await document.fonts.load('16px Alagard').catch(() => {});
  const params = new URLSearchParams(location.hash.slice(1));
  const dev = params.get('dev');
  const bootEl = document.getElementById('boot');
  const start = async () => {
    if (dev) {
      const { devRun } = await import('./game/newgame');
      devRun(Object.fromEntries(params));
      await modes.go(dev, Object.fromEntries(params), { transition: 'cut' });
    } else await modes.go(modes.has('menu') ? 'menu' : 'sandbox', undefined, { transition: 'cut' });
  };
  await start();
  bootEl?.classList.add('gone'); setTimeout(() => bootEl?.remove(), 1200);
  if (settings.data.fullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  addEventListener('keydown', (e) => { if (e.code === 'F11') { e.preventDefault(); document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } });
}
boot();
