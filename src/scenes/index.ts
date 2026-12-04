// Mode registry: every file matching src/**/*.mode.ts that exports MODE_ID + default factory is registered automatically.
import { modes } from '../core/modes';
const mods = import.meta.glob('../**/*.mode.ts', { eager: true }) as Record<string, { MODE_ID?: string; default?: () => any }>;
export function registerModes() {
  for (const [path, m] of Object.entries(mods)) {
    if (m.MODE_ID && typeof m.default === 'function') modes.register(m.MODE_ID, m.default as any);
    else console.warn('[modes] skipped', path);
  }
}
