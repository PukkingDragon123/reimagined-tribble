#!/usr/bin/env python3
"""Poly Haven model -> SALTCROWN pixel-art low-poly GLB (GFX-WORLD asset pipeline).

Runs the owner's lowpix converter (repo PukkingDragon123/symmetrical-goggles) in its `pixel` style with a soft painted
light (the game lights the albedo with a real sun) at a fixed texel density per item, real-world size (metres, from the
Poly Haven info), and copies the GLB to public/models/world/<name>.glb. Credits are written to art/lowpix/credits.json.

usage:  LOWPIX=/path/to/symmetrical-goggles python3 src/gfx/props/pipeline/pxconv.py [names...]
"""
import json, os, shutil, subprocess, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
LOWPIX = os.environ.get('LOWPIX', '/tmp/claude-0/s/822644595756/scratchpad/lp/lowpix-repo')
CACHE = os.environ.get('PH_CACHE', '/tmp/claude-0/s/822644595756/scratchpad/lp/src')
WORK = os.environ.get('PX_WORK', '/tmp/claude-0/s/822644595756/scratchpad/lp/px')
sys.path.insert(0, LOWPIX)
from lowpix.convert import _open  # Poly Haven needs a real User-Agent

def ph_info(i):
    with _open('https://api.polyhaven.com/info/' + i) as r: return json.loads(r.read())

def run(it, D):
    name, src = it['name'], it['src']
    info = ph_info(src); h = it.get('h') or info['dimensions'][2] / 1000.0
    local = os.path.join(CACHE, src, src + '_1k.gltf')
    source = local if os.path.exists(local) else 'polyhaven:' + src
    o = {**D, **it}; out = os.path.join(WORK, name)
    cmd = [sys.executable, '-m', 'lowpix', 'convert', source, '--style', o['style'], '--height', f'{h:.3f}', '--density', str(o['d']),
           '--tris', str(o['t']), '--light', str(o['light']), '--smooth', str(o['smooth']), '--detail', str(o['detail']),
           '--ramps', str(o['ramps']), '--steps', str(o['steps']), '--name', name, '-o', out, '--no-outline' if not o['outline'] else '--outline']
    if o.get('yaw'): cmd += ['--yaw', str(o['yaw'])]
    p = subprocess.run(cmd, cwd=LOWPIX, capture_output=True, text=True)
    glb = os.path.join(out, name + '.glb')
    if p.returncode or not os.path.exists(glb): return name, None, p.stderr[-600:]
    dst = os.path.join(ROOT, 'public/models/world', name + '.glb'); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(glb, dst)
    rep = json.load(open(os.path.join(out, name + '_report.json')))
    return name, {'src': src, 'title': info['name'], 'authors': list(info['authors']), 'url': 'https://polyhaven.com/a/' + src,
                  'license': 'CC0', 'h': round(h, 3), 'tris': rep.get('tris'), 'atlas': rep.get('atlas'), 'density': o['d']}, None

if __name__ == '__main__':
    cfg = json.load(open(os.path.join(ROOT, 'art/lowpix/convert.json'))); want = set(sys.argv[1:])
    items = [i for i in cfg['items'] if not want or i['name'] in want]
    cp = os.path.join(ROOT, 'art/lowpix/credits.json'); credits = json.load(open(cp)) if os.path.exists(cp) else {}
    with ThreadPoolExecutor(int(os.environ.get('JOBS', '3'))) as ex:
        for name, c, err in ex.map(lambda it: run(it, cfg['defaults']), items):
            if c: credits[name] = c; print('ok', name, c['tris'], 'tris', c['atlas'], 'h', c['h'], flush=True)
            else: print('FAIL', name, err, flush=True)
    json.dump(dict(sorted(credits.items())), open(cp, 'w'), indent=1)
