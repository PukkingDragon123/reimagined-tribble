import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const b = getBounds(n); console.log(n.getName(), m.getName(), m.listPrimitives().map(p => p.getIndices()?.getCount()/3 + ' ' + p.getMaterial()?.getName()).join('|'), 'min', b.min.map(v=>v.toFixed(2)).join(','), 'max', b.max.map(v=>v.toFixed(2)).join(','), 'skin', !!n.getSkin(), 'T', n.getTranslation().map(v=>v.toFixed(2)), 'S', n.getScale().map(v=>v.toFixed(3))); }
}
