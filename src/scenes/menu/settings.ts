// Settings screen: the captain's logbook settings pages from the UI kit (ui/pause.ts: audio, video, gameplay,
// controls; LB / RB or Q / E switch categories), opened standalone from the main menu and from the pause menu.
// This module adds what applying a setting needs outside the UI: render scale -> engine.resize(), and an FPS
// readout (Show FPS) in the pixel font.
import { engine } from '../../core/engine';
import { settings, type Settings } from '../../core/settings';
import { pauseMenu } from '../../ui';

let installed = false;
let lastScale = settings.data.renderScale;
let fpsEl: HTMLElement | null = null;

function applyFps(on: boolean) {
  if (on && !fpsEl && !document.getElementById('fps-readout')) {
    const el = (fpsEl = document.createElement('div')); el.id = 'fps-readout';
    Object.assign(el.style, { position: 'fixed', right: '10px', top: '8px', zIndex: '9999', pointerEvents: 'none', font: '16px NanoPlus, monospace', color: '#e8d6a8', textShadow: '0 1px 1px #000, 0 0 4px #000' } as CSSStyleDeclaration);
    document.body.appendChild(el);
    let acc = 0;
    engine.onUpdate((_dt, rdt) => { acc += rdt; if (fpsEl && acc > 0.25) { acc = 0; fpsEl.textContent = `${Math.round(engine.fps)} FPS`; } });
  }
  if (fpsEl) fpsEl.style.display = on ? '' : 'none';
}

/** Hook the settings that need an engine call to take effect (idempotent; runs on import). */
export function installSettingsHooks() {
  if (installed) return; installed = true;
  settings.onChange((s: Settings) => {
    if (s.renderScale !== lastScale) { lastScale = s.renderScale; engine.resize(); }
    applyFps(!!s.showFps);
  });
  applyFps(!!settings.data.showFps);
}
installSettingsHooks();

/** Open the Settings book standalone (main menu). Resolves when it is closed. */
export function openSettings(): Promise<void> {
  installSettingsHooks();
  pauseMenu.openSettings();
  return new Promise((res) => {
    const poll = engine.onUpdate(() => { if (!pauseMenu.isOpen) { poll(); res(); } });
    // isOpen flips on the next frame
    setTimeout(() => { if (!pauseMenu.isOpen) { poll(); res(); } }, 4000);
  });
}
