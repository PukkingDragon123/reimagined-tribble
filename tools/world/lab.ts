// Standalone boot for the world lab (dev only): engine + input + the worldlab mode, nothing else.
import '../../src/ui/theme.css';
import { engine } from '../../src/core/engine';
import { input } from '../../src/core/input';
import { modes } from '../../src/core/modes';
import worldlab, { MODE_ID } from '../../src/scenes/dev/worldlab.mode';
import { installStyle } from '../../src/gfx/style';

engine.init(document.getElementById('app')!);
input.init();
if (!location.hash.includes('style=0')) installStyle(engine);   // the Saltcrown look, as in main.ts
engine.onUpdate((dt, realDt) => { input.update(realDt); modes.update(dt, realDt); input.endFrame(); });
(window as unknown as { __fps: () => number }).__fps = () => engine.fps;
modes.register(MODE_ID, worldlab);
modes.go(MODE_ID, Object.fromEntries(new URLSearchParams(location.hash.slice(1))), { transition: 'cut' });
