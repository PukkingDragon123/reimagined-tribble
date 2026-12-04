// Bundles sim.test.ts with rolldown (ships with vite 8) and runs it in node.
import { build } from 'rolldown';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../../../node_modules/.cache/saltcrown-combat-test.mjs'); // inside the repo so 'three' resolves
await build({ input: path.join(here, 'sim.test.ts'), platform: 'node', logLevel: 'warn', output: { file: out, format: 'esm' }, external: [/^three/] , write: true });
const m = await import(pathToFileURL(out).href + '?t=' + Date.now());
process.exitCode = m.main() ? 1 : 0;
