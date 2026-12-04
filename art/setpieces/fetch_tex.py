#!/usr/bin/env python3
"""SETPIECES texture pipeline: CC0 PBR sets (Poly Haven + ambientCG) -> public/models/setpieces/tex/<name>_{diff,nor,arm}.jpg

diff: sRGB albedo (RGB; nets keep their opacity in a separate <name>_alpha.jpg)
nor : OpenGL normal map (linear)
arm : R = ambient occlusion, G = roughness, B = metalness (linear)
Downloads are cached in art/setpieces/.cache (git-ignored). Credits -> art/setpieces/tex_credits.json.
usage: python3 -I art/setpieces/fetch_tex.py [name ...]
"""
import io, json, os, subprocess, sys, zipfile
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CACHE = os.path.join(ROOT, 'art', 'setpieces', '.cache', 'tex')
OUT = os.path.join(ROOT, 'public', 'models', 'setpieces', 'tex')
UA = 'saltcrown-setpieces/1.0'

# name: (source, id, out px, extra)
SETS = {
    'whitewash':   ('ph', 'worn_mossy_plasterwall', 2048, {}),
    'limewash':    ('ph', 'white_rough_plaster', 2048, {}),
    'rubble':      ('ph', 'rustic_stone_wall', 2048, {}),
    'bone':        ('ph', 'plaster_stone_wall_01', 2048, {}),
    'statue':      ('ph', 'rock_boulder_dry', 2048, {}),
    'crust':       ('ph', 'coral_mud_01', 1024, {}),
    'thatch':      ('ph', 'reed_roof_04', 1024, {}),
    'planks':      ('ph', 'weathered_planks', 1024, {}),
    'paintwood':   ('ph', 'wood_peeling_paint_weathered', 1024, {}),
    'linen':       ('ph', 'rough_linen', 1024, {}),
    'sandblock':   ('ph', 'seaworn_sandstone_brick', 1024, {}),
    'pitted':      ('ph', 'rock_pitted_mossy', 1024, {}),
    'slabs':       ('ph', 'monastery_stone_floor', 1024, {}),
    'beam':        ('ph', 'rough_wood', 1024, {}),
    'moss':        ('acg', 'Moss003', 2048, {}),
    'rope':        ('acg', 'Rope001', 1024, {}),
    'net':         ('acg', 'Net002B', 1024, {'alpha': True}),
    'verdigris':   ('acg', 'Metal058B', 1024, {'metal': True}),
    'brass':       ('acg', 'Metal048C', 1024, {'metal': True}),
    'iron':        ('acg', 'Metal053C', 1024, {'metal': True}),
    'sand':        ('ph', 'coast_sand_01', 1024, {}),
    'canvas':      ('ph', 'rough_linen', 1024, {'grade': (0.93, 0.87, 0.74)}),   # sailcloth: the linen photo, desaturated + warm
    'coralwall':   ('ph', 'coral_fort_wall_01', 2048, {}),
}

def curl(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if not os.path.exists(dest):
        subprocess.run(['curl', '-sSfL', '-A', UA, '-o', dest, url], check=True)
    return dest

def ph_set(pid, px):
    res = '2k' if px > 1024 else '1k'
    files = json.load(open(curl(f'https://api.polyhaven.com/files/{pid}', os.path.join(CACHE, pid, 'files.json'))))
    info = json.load(open(curl(f'https://api.polyhaven.com/info/{pid}', os.path.join(CACHE, pid, 'info.json'))))
    def get(key):
        e = files.get(key, {}).get(res, {})
        f = e.get('jpg') or e.get('png')
        return Image.open(curl(f['url'], os.path.join(CACHE, pid, os.path.basename(f['url'])))) if f else None
    diff, nor = get('Diffuse') or get('diff'), get('nor_gl')
    arm = get('arm')
    if arm is None:
        ao, rough = get('AO') or get('ao'), get('Rough') or get('rough')
        arm = (ao, rough)
    credit = {'source': 'Poly Haven', 'id': pid, 'title': info.get('name'), 'authors': list(info.get('authors', {}).keys()),
              'url': f'https://polyhaven.com/a/{pid}', 'license': 'CC0'}
    return diff, nor, arm, None, credit

def acg_set(aid, px):
    res = '2K' if px > 1024 else '1K'
    z = curl(f'https://ambientcg.com/get?file={aid}_{res}-JPG.zip', os.path.join(CACHE, aid, f'{aid}_{res}-JPG.zip'))
    zf = zipfile.ZipFile(z)
    def get(suffix):
        for n in zf.namelist():
            if n.endswith(f'_{suffix}.jpg') or n.endswith(f'_{suffix}.png'):
                return Image.open(io.BytesIO(zf.read(n)))
        return None
    diff, nor = get('Color'), get('NormalGL')
    ao, rough, metal, alpha = get('AmbientOcclusion'), get('Roughness'), get('Metalness'), get('Opacity')
    credit = {'source': 'ambientCG', 'id': aid, 'title': aid, 'authors': ['Lennart Demes (ambientCG)'],
              'url': f'https://ambientcg.com/view?id={aid}', 'license': 'CC0'}
    return diff, nor, (ao, rough, metal), alpha, credit

def fit(im, px, mode):
    im = im.convert(mode)
    return im.resize((px, px), Image.LANCZOS) if im.size != (px, px) else im

def build(name):
    src, sid, px, extra = SETS[name]
    diff, nor, arm, alpha, credit = (ph_set if src == 'ph' else acg_set)(sid, px)
    os.makedirs(OUT, exist_ok=True)
    d = fit(diff, px, 'RGB')
    if extra.get('grade'):  # desaturate, keep the photo's luminance detail, re-tint
        L = d.convert('L'); r, g, b = extra['grade']
        import statistics
        m = statistics.fmean(L.getdata()) or 1
        k = 0.78 * 255 / m
        d = Image.merge('RGB', [L.point(lambda v, c=c: max(0, min(255, int(v * k * c)))) for c in (r, g, b)])
    d.save(os.path.join(OUT, f'{name}_diff.jpg'), quality=88, optimize=True, progressive=True)
    fit(nor, px, 'RGB').save(os.path.join(OUT, f'{name}_nor.jpg'), quality=90, optimize=True)
    if isinstance(arm, tuple):
        ao, rough = arm[0], arm[1]
        metal = arm[2] if len(arm) > 2 else None
        size = (px, px)
        R = fit(ao, px, 'L') if ao is not None else Image.new('L', size, 255)
        G = fit(rough, px, 'L') if rough is not None else Image.new('L', size, 200)
        B = fit(metal, px, 'L') if metal is not None else Image.new('L', size, 255 if extra.get('metal') else 0)
        Image.merge('RGB', (R, G, B)).save(os.path.join(OUT, f'{name}_arm.jpg'), quality=90, optimize=True)
    else:
        fit(arm, px, 'RGB').save(os.path.join(OUT, f'{name}_arm.jpg'), quality=90, optimize=True)
    if extra.get('alpha') and alpha is not None:
        fit(alpha, px, 'L').save(os.path.join(OUT, f'{name}_alpha.jpg'), quality=92, optimize=True)
    print('ok', name, src, sid, px)
    return credit

if __name__ == '__main__':
    want = sys.argv[1:] or list(SETS)
    cpath = os.path.join(ROOT, 'art', 'setpieces', 'tex_credits.json')
    credits = json.load(open(cpath)) if os.path.exists(cpath) else {}
    for n in want:
        credits[n] = build(n)
    json.dump(credits, open(cpath, 'w'), indent=1)
