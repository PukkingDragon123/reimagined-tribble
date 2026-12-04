// Offline helper for tools/chars/hdhead.py: meshoptimizer simplification over stdin/stdout JSON.
// in:  { pos: number[] (xyz), idx: number[], attr?: number[], stride?: number, weights?: number[], lock?: number[],
//        target: number (triangles), err?: number, flags?: string[] }
// out: { idx: number[], err: number }
// meshoptimizer (MIT) is resolved from tools/world/node_modules (read-only use).
import { MeshoptSimplifier as S } from '../world/node_modules/meshoptimizer/meshopt_simplifier.module.js';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', async () => {
  await S.ready;
  const q = JSON.parse(raw);
  const pos = new Float32Array(q.pos);
  const idx = new Uint32Array(q.idx);
  const target = Math.min(idx.length, Math.max(3, Math.round(q.target) * 3));
  const flags = q.flags || [];
  let out;
  if (q.attr && q.stride) {
    const lock = q.lock ? new Uint8Array(q.lock) : null;
    out = S.simplifyWithAttributes(idx, pos, 3, new Float32Array(q.attr), q.stride, q.weights, lock, target, q.err ?? 1, flags);
  } else out = S.simplify(idx, pos, 3, target, q.err ?? 1, flags);
  process.stdout.write(JSON.stringify({ idx: Array.from(out[0]), err: out[1] }));
});
