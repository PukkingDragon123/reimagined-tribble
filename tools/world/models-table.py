#!/usr/bin/env python3
"""Regenerate the MODELS table in src/gfx/models.ts from public/models/world/*.glb (bounds, tris) + art/lowpix/credits.json.
Spec-built models (lowpix units) and gacha imports are scaled to the heights in H below. Only the block between the
'// <models-table>' markers is rewritten."""
import json, math, os, re, struct
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
H = {'cannonball': 0.16, 'oysters': 0.22, 'sea_glass': 0.05, 'hermit_shells': 0.1, 'tube_worms': 0.45, 'tonic_bottle': 0.24, 'tonic_jar': 0.18, 'anchor': 1.5}
METAL = {'cannon': 0.35, 'lantern': 0.55, 'oil_lamp': 0.45, 'brass_pot': 0.75, 'statue_shark': 0.65, 'statue_whale': 0.65, 'anchor': 0.6, 'compass': 0.5,
         'goblets': 0.75, 'candleholders': 0.7, 'pocket_watch': 0.7, 'magnifier': 0.4, 'spade': 0.3, 'cannonball': 0.6}
GLAZE = {'vase', 'tea_set', 'bottles', 'pot', 'tonic_bottle', 'tonic_jar', 'pot_enamel', 'bust', 'sea_glass'}
VARIANT_FIRST = {'tube_worms', 'oysters', 'hermit_shells', 'sea_glass', 'tonic_bottle', 'tonic_jar'}
def q2m(q):
    x, y, z, w = q; return [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]
def bounds(path, first):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20+n])
    sc = J['scenes'][J.get('scene', 0)]['nodes']
    if first and len(sc) == 1 and 'mesh' not in J['nodes'][sc[0]] and len(J['nodes'][sc[0]].get('children', [])) > 1 and all('mesh' not in J['nodes'][c] for c in J['nodes'][sc[0]]['children']):
        sc = J['nodes'][sc[0]]['children'][:1]
    elif first and len(sc) > 1: sc = sc[:1]
    lo = [1e9]*3; hi = [-1e9]*3; tris = 0
    def walk(i, M, t):
        nonlocal tris
        nd = J['nodes'][i]; R = q2m(nd.get('rotation', [0, 0, 0, 1])); S = nd.get('scale', [1, 1, 1]); T = nd.get('translation', [0, 0, 0])
        L = [[R[r][c]*S[c] for c in range(3)] for r in range(3)]
        M2 = [[sum(M[r][k]*L[k][c] for k in range(3)) for c in range(3)] for r in range(3)]; t2 = [t[r] + sum(M[r][k]*T[k] for k in range(3)) for r in range(3)]
        if 'mesh' in nd:
            for p in J['meshes'][nd['mesh']]['primitives']:
                a = J['accessors'][p['attributes']['POSITION']]; mn, mx = a['min'], a['max']
                tris += (J['accessors'][p['indices']]['count'] if 'indices' in p else a['count']) // 3
                for cx in (mn[0], mx[0]):
                    for cy in (mn[1], mx[1]):
                        for cz in (mn[2], mx[2]):
                            w = [t2[r] + M2[r][0]*cx + M2[r][1]*cy + M2[r][2]*cz for r in range(3)]
                            for k in range(3): lo[k] = min(lo[k], w[k]); hi[k] = max(hi[k], w[k])
        for c in nd.get('children', []): walk(c, M2, t2)
    for i in sc: walk(i, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0, 0, 0])
    return [hi[k]-lo[k] for k in range(3)], tris
cred = json.load(open(os.path.join(ROOT, 'art/lowpix/credits.json')))
lines = []
for f in sorted(os.listdir(os.path.join(ROOT, 'public/models/world'))):
    if not f.endswith('.glb'): continue
    n = f[:-4]; size, tris = bounds(os.path.join(ROOT, 'public/models/world', f), n in VARIANT_FIRST)
    h = H.get(n) or (cred.get(n, {}).get('h')) or size[1]; k = h / max(1e-6, size[1])
    rough = 0.5 if n in METAL else 0.45 if n in GLAZE else 0.88
    lines.append(f"  {n}: {{ h: {h:.3f}, size: [{size[0]*k:.3f}, {h:.3f}, {size[2]*k:.3f}], tris: {tris}, metal: {METAL.get(n, 0)}, rough: {rough}{', variant: 0' if n in VARIANT_FIRST else ''} }},")
p = os.path.join(ROOT, 'src/gfx/models.ts'); s = open(p).read()
s = re.sub(r'// <models-table>.*?// </models-table>', '// <models-table>\n' + '\n'.join(lines) + '\n  // </models-table>', s, flags=re.S)
open(p, 'w').write(s); print(len(lines), 'models')
