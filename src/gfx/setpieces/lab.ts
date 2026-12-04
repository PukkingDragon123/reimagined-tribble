// Standalone boot for the SETPIECES lab (dev only): engine + input + the setpieces mode, nothing else.
import '../../ui/theme.css';
import { engine } from '../../core/engine';
import { input } from '../../core/input';
import { modes } from '../../core/modes';
import lab, { MODE_ID } from '../../scenes/dev/setpieces.mode';

engine.init(document.getElementById('app')!);
input.init();
engine.onUpdate((dt, realDt) => { input.update(realDt); modes.update(dt, realDt); input.endFrame(); });
(window as unknown as { __fps: () => number }).__fps = () => engine.fps;
modes.register(MODE_ID, lab);
modes.go(MODE_ID, Object.fromEntries(new URLSearchParams(location.hash.slice(1))), { transition: 'cut' });
