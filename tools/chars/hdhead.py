#!/usr/bin/env python3
"""SALTCROWN / CHARS - offline builder for the HD heads, hands and hair (src/chars/hd).

Source: MakeHuman 1.1 base mesh hm08, targets and system assets (all CC0 since Sept 2020).
  python3 tools/chars/hdhead.py            build everything into public/models/chars/hd/
  python3 tools/chars/hdhead.py --preview DIR   also write flat-shaded previews of the decimated parts to DIR
Needs numpy + Pillow, and node (meshoptimizer from tools/world/node_modules, see tools/chars/simplify.mjs).
Downloads (cached, gitignored) go to art/chars/.cache/mh/.

What it does
  head  : the head UV island + mouth bag + eye pockets of hm08, decimated (meshopt, border-locked, face-weighted)
          to ~900 tris; keeps hm08 vertices so every MakeHuman target applies to it directly.
  hand  : the left hand island, decimated, re-framed into the Limbo hand frame (wrist at 0, fingers -Y,
          thumb +Z, back of the hand +X), skin weights for hand/fing1/fing2/thumb.
  eyes, brows (3 styles), lashes, teeth : MakeHuman proxies fitted to hm08 (mhclo), teeth decimated.
  hair  : MakeHuman hair proxies (short01-04, bob02, long01, ponytail01, braid01, afro01) fitted and decimated.
  beards: alpha cards grown on the hm08 face surface per style (full, long, braided, moustache, goatee, chops,
          handlebar, soul patch, chin strap).
  morphs: identity (macro gender/age/weight/muscle/ethnic + ~70 face detail modifiers) and expression units
          (blink, brows, jaw, smile, frown, pucker, sneer...) as sparse int16 deltas per part.
  atlas : one 1024 face atlas per skin variant (young/middle/old x male/female; MakeHuman photo skins),
          skin normalised to a neutral detail layer (tinted per character in the shader) + a normal map
          derived from the skin detail; the normal map's alpha is the iris mask. Hair textures 1024, normalised.
"""
import os, sys, json, zipfile, subprocess, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CACHE = os.path.join(ROOT, 'art', 'chars', '.cache', 'mh')
X = os.path.join(CACHE, 'x')
TG = os.path.join(CACHE, 'targets')
OUT = os.path.join(ROOT, 'public', 'models', 'chars', 'hd')
RAW = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/'
ZIPURL = 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip'
Q = 4096.0  # delta quantisation: int16 steps per decimetre

# ------------------------------------------------------------------ morph sets
MW = [('averagemuscle', 'averageweight'), ('averagemuscle', 'minweight'), ('averagemuscle', 'maxweight'),
      ('maxmuscle', 'averageweight'), ('maxmuscle', 'maxweight'), ('minmuscle', 'averageweight')]
ETH = ('african', 'asian', 'caucasian')
IDENT = []
for g in ('male', 'female'):
    for a in ('young', 'old'):
        for m, w in MW:
            IDENT.append(('u_%s_%s_%s_%s' % (g[0], a[0], m[:3], w[:3]), ['macrodetails/universal-%s-%s-%s-%s' % (g, a, m, w)]))
        for e in ETH:
            IDENT.append(('e_%s_%s_%s' % (e[:3], g[0], a[0]), ['macrodetails/%s-%s-%s' % (e, g, a)]))
LR = lambda f: [f % 'l', f % 'r']
IDENT += [
    ('headFat', ['head/head-fat-incr']), ('headThin', ['head/head-fat-decr']), ('headOval', ['head/head-oval']),
    ('headRound', ['head/head-round']), ('headSquare', ['head/head-square']), ('headRect', ['head/head-rectangular']),
    ('headTri', ['head/head-triangular']), ('headInvTri', ['head/head-invertedtriangular']), ('headDiamond', ['head/head-diamond']),
    ('headAge', ['head/head-age-incr']),
    ('chinOut', ['chin/chin-prominent-incr']), ('chinIn', ['chin/chin-prominent-decr']), ('chinWide', ['chin/chin-width-incr']),
    ('chinNarrow', ['chin/chin-width-decr']), ('chinCleft', ['chin/chin-cleft-incr']), ('jawBones', ['chin/chin-bones-incr']),
    ('chinJut', ['chin/chin-prognathism-incr']), ('chinTall', ['chin/chin-height-incr']), ('jowl', ['chin/chin-jaw-drop-incr']),
    ('noseWide', ['nose/nose-scale-horiz-incr']), ('noseNarrow', ['nose/nose-scale-horiz-decr']), ('noseLong', ['nose/nose-scale-vert-incr']),
    ('noseShort', ['nose/nose-scale-vert-decr']), ('noseHump', ['nose/nose-hump-incr']), ('noseBulb', ['nose/nose-point-width-incr']),
    ('noseBig', ['nose/nose-volume-incr']), ('noseSmall', ['nose/nose-volume-decr']), ('noseHook', ['nose/nose-curve-convex']),
    ('noseSnub', ['nose/nose-curve-concave']), ('noseGreek', ['nose/nose-greek-incr']), ('noseFlare', ['nose/nose-flaring-incr']),
    ('nostrilsWide', ['nose/nose-nostrils-width-incr']), ('noseDown', ['nose/nose-trans-down']), ('noseUp', ['nose/nose-point-up']),
    ('noseDeep', ['nose/nose-scale-depth-incr']),
    ('mouthWide', ['mouth/mouth-scale-horiz-incr']), ('mouthNarrow', ['mouth/mouth-scale-horiz-decr']),
    ('lipLowFull', ['mouth/mouth-lowerlip-volume-incr']), ('lipUpFull', ['mouth/mouth-upperlip-volume-incr']),
    ('lipUpThin', ['mouth/mouth-upperlip-volume-decr']), ('lipLowThin', ['mouth/mouth-lowerlip-volume-decr']),
    ('mouthDown', ['mouth/mouth-angles-down']), ('mouthUp', ['mouth/mouth-angles-up']), ('laughLines', ['mouth/mouth-laugh-lines-in']),
    ('dimples', ['mouth/mouth-dimples-in']), ('mouthTall', ['mouth/mouth-scale-vert-incr']),
    ('eyesBig', LR('eyes/%s-eye-scale-incr')), ('eyesSmall', LR('eyes/%s-eye-scale-decr')), ('eyeBags', LR('eyes/%s-eye-bag-incr')),
    ('eyeHooded', LR('eyes/%s-eye-eyefold-down')), ('eyeAlmond', LR('eyes/%s-eye-corner1-up')), ('eyeNarrow', LR('eyes/%s-eye-height2-decr')),
    ('eyeOpen', LR('eyes/%s-eye-height2-incr')), ('eyesLow', LR('eyes/%s-eye-trans-down')), ('eyesDeep', LR('eyes/%s-eye-push1-in')),
    ('browLow', ['eyebrows/eyebrows-trans-down']), ('browHigh', ['eyebrows/eyebrows-trans-up']), ('browArch', ['eyebrows/eyebrows-angle-up']),
    ('browFlat', ['eyebrows/eyebrows-angle-down']), ('browHeavy', ['eyebrows/eyebrows-trans-forward']),
    ('foreheadShort', ['forehead/forehead-scale-vert-decr']), ('foreheadTall', ['forehead/forehead-scale-vert-incr']),
    ('templesIn', ['forehead/forehead-temple-decr']), ('foreheadOut', ['forehead/forehead-trans-forward']), ('foreheadRound', ['forehead/forehead-nubian-incr']),
    ('cheekBones', LR('cheek/%s-cheek-bones-incr')), ('cheekFull', LR('cheek/%s-cheek-volume-incr')), ('cheekGaunt', LR('cheek/%s-cheek-volume-decr')),
    ('cheekHollow', LR('cheek/%s-cheek-inner-decr')),
    ('earsBig', LR('ears/%s-ear-scale-incr')), ('earsSmall', LR('ears/%s-ear-scale-decr')), ('earsOut', LR('ears/%s-ear-flap-incr')),
    ('earLobes', LR('ears/%s-ear-lobe-incr')), ('earsPointed', LR('ears/%s-ear-shape-pointed')),
    ('neckThick', ['neck/neck-scale-horiz-incr', 'neck/neck-scale-depth-incr']), ('neckDouble', ['neck/neck-double-incr']),
]
U = 'expression/units/caucasian/'
EXPR = [
    ('blinkL', [U + 'eye-left-closure']), ('blinkR', [U + 'eye-right-closure']),
    ('wide', [U + 'eye-left-opened-up', U + 'eye-right-opened-up']), ('squint', [U + 'eye-left-slit', U + 'eye-right-slit']),
    ('browDown', [U + 'eyebrows-left-down', U + 'eyebrows-right-down']), ('browInner', [U + 'eyebrows-left-inner-up', U + 'eyebrows-right-inner-up']),
    ('browOuter', [U + 'eyebrows-left-extern-up', U + 'eyebrows-right-extern-up']),
    ('jaw', [U + 'mouth-open']), ('smile', [U + 'mouth-upward-retraction']), ('lipUp', [U + 'mouth-elevation']),
    ('frown', [U + 'mouth-depression']), ('pucker', [U + 'mouth-pursing']), ('stretch', [U + 'mouth-retraction']),
    ('sneer', [U + 'nose-left-elevation', U + 'nose-right-elevation']),
]
MORPHS = IDENT + EXPR
# hair proxies kept, with their decimation budgets (triangles)
HAIRS = {'short01': 700, 'short02': 760, 'short03': 640, 'short04': 560, 'bob02': 760,
         'long01': 860, 'ponytail01': 880, 'braid01': 880, 'afro01': 760}
BROWS = {'thick': 'eyebrow009', 'mid': 'eyebrow001', 'thin': 'eyebrow010'}
SKINS = {  # variant -> MakeHuman photo skin (the detail layer; colour comes from the look)
    'ym': 'young_caucasian_male', 'mm': 'middleage_caucasian_male', 'om': 'old_caucasian_male',
    'yf': 'young_caucasian_female', 'mf': 'middleage_caucasian_female', 'of': 'old_caucasian_female',
}
A = 1024  # atlas size
# atlas slots (x, y, w, h) in pixels, top-left origin
SLOT = {
    'head': (0, 0, 528, 1000), 'hand': (532, 0, 300, 288), 'eye': (836, 0, 188, 188), 'mouth': (836, 192, 188, 140),
    'pocket': (532, 292, 240, 148), 'teeth': (776, 336, 248, 248), 'neck': (532, 444, 240, 140),
    'brow_thick': (532, 588, 240, 110), 'brow_mid': (532, 700, 240, 110), 'brow_thin': (532, 812, 240, 110),
    'lash': (776, 588, 248, 110), 'beard': (776, 700, 248, 160), 'beard2': (776, 862, 248, 162),
}


BAKE = []  # (hi pos, hi base idx, hi atlas uv, hi tris, lo pos, lo base idx, lo atlas uv, lo tris) for the normal bake


def log(*a):
    print(*a, flush=True)


# ------------------------------------------------------------------ inputs
def fetch(url, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    r = subprocess.run(['curl', '-sfL', '--max-time', '600', '-o', dst + '.part', url])
    if r.returncode != 0:
        raise SystemExit('download failed: ' + url)
    os.replace(dst + '.part', dst)


def ensure_inputs():
    base = os.path.join(CACHE, 'base.obj')
    if not os.path.exists(base):
        fetch(RAW + 'data/3dobjs/base.obj', base)
    zp = os.path.join(CACHE, 'makehuman_system_assets_cc0.zip')
    if not os.path.exists(zp):
        fetch(ZIPURL, zp)
    need = ['skins/', 'hair/', 'eyes/', 'eyebrows/', 'eyelashes/', 'teeth/teeth_base/']
    z = zipfile.ZipFile(zp)
    for n in z.namelist():
        if any(n.startswith(p) for p in need) and not n.endswith('/') and not os.path.exists(os.path.join(X, n)):
            z.extract(n, X)
    for name, files in MORPHS:
        for f in files:
            p = os.path.join(TG, f + '.target')
            if not os.path.exists(p):
                fetch(RAW + 'data/targets/' + f + '.target', p)


def load_obj(path):
    V, VT, F, G, g = [], [], [], [], '?'
    for l in open(path):
        if l.startswith('v '):
            V.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('vt '):
            VT.append([float(x) for x in l.split()[1:3]])
        elif l.startswith('g '):
            g = l.split()[1].strip()
        elif l.startswith('f '):
            ps = [p.split('/') for p in l.split()[1:]]
            F.append(([int(p[0]) - 1 for p in ps], [int(p[1]) - 1 if len(p) > 1 and p[1] else -1 for p in ps]))
            G.append(g)
    return np.array(V, float), (np.array(VT, float) if VT else np.zeros((0, 2))), F, G


_tc = {}
def target(f):
    if f not in _tc:
        rows = [l.split() for l in open(os.path.join(TG, f + '.target')) if l.strip() and not l.startswith('#')]
        if rows:
            a = np.array(rows, float)
            _tc[f] = (a[:, 0].astype(int), a[:, 1:4])
        else:
            _tc[f] = (np.zeros(0, int), np.zeros((0, 3)))
    return _tc[f]


def morph_dense(files, nv):
    D = np.zeros((nv, 3))
    for f in files:
        i, d = target(f)
        D[i] += d
    return D


def load_mhclo(path):
    refs, ws, offs, sc = [], [], [], {}
    on = False
    for l in open(path):
        t = l.split()
        if not t or t[0].startswith('#'):
            continue
        if t[0] in ('x_scale', 'y_scale', 'z_scale'):
            sc[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
        elif t[0] == 'verts':
            on = True
        elif t[0] in ('delete_verts',):
            on = False
        elif on:
            if len(t) == 1:
                refs.append([int(t[0])] * 3); ws.append([1, 0, 0]); offs.append([0, 0, 0])
            elif len(t) >= 9:
                refs.append([int(x) for x in t[:3]]); ws.append([float(x) for x in t[3:6]]); offs.append([float(x) for x in t[6:9]])
    return np.array(refs), np.array(ws), np.array(offs), sc


def fit(clo, B):
    refs, ws, offs, sc = clo
    s = np.ones(3)
    for k, ax in (('x', 0), ('y', 1), ('z', 2)):
        if k in sc:
            a, b, d = sc[k]
            s[ax] = abs(B[a, ax] - B[b, ax]) / d
    return (B[refs] * ws[:, :, None]).sum(1) + offs * s


def fit_delta(clo, D):
    refs, ws, _, _ = clo
    return (D[refs] * ws[:, :, None]).sum(1)


# ------------------------------------------------------------------ mesh helpers
def tri_faces(F, idx):
    """triangulate quads (shorter diagonal) -> list of (vi[3], ti[3])"""
    return idx


def build_part(V, VT, F, faces):
    """faces: list of face ids -> unique (vi, ti) vertices, triangles"""
    key, pv, pt, tris = {}, [], [], []
    for fi in faces:
        vi, ti = F[fi]
        loc = []
        for a, b in zip(vi, ti):
            k = (a, b)
            if k not in key:
                key[k] = len(pv); pv.append(a); pt.append(b)
            loc.append(key[k])
        if len(loc) == 3:
            tris.append(loc)
        else:
            p = V[[vi[0], vi[1], vi[2], vi[3]]]
            if np.linalg.norm(p[0] - p[2]) <= np.linalg.norm(p[1] - p[3]):
                tris += [[loc[0], loc[1], loc[2]], [loc[0], loc[2], loc[3]]]
            else:
                tris += [[loc[0], loc[1], loc[3]], [loc[1], loc[2], loc[3]]]
    return np.array(pv), np.array(pt), np.array(tris)


def simplify(pos, tris, target, attr=None, weights=None, lock=None, flags=(), err=1.0):
    q = {'pos': pos.astype(np.float32).ravel().tolist(), 'idx': tris.ravel().tolist(), 'target': int(target), 'err': err, 'flags': list(flags)}
    if attr is not None:
        q['attr'] = attr.astype(np.float32).ravel().tolist(); q['stride'] = attr.shape[1]; q['weights'] = list(weights)
        if lock is not None:
            q['lock'] = [int(x) for x in lock]
    r = subprocess.run(['node', os.path.join(HERE, 'simplify.mjs')], input=json.dumps(q), capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(r.stderr)
    o = json.loads(r.stdout)
    return np.array(o['idx'], int).reshape(-1, 3)


def compact(tris, *arrs):
    used = np.unique(tris)
    remap = -np.ones(int(tris.max()) + 1 if len(tris) else 0, int)
    remap[used] = np.arange(len(used))
    return remap[tris], [a[used] for a in arrs], used


def border_verts(tris, n):
    from collections import Counter
    c = Counter()
    for t in tris:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            c[(min(a, b), max(a, b))] += 1
    m = np.zeros(n, bool)
    for (a, b), k in c.items():
        if k == 1:
            m[a] = m[b] = True
    return m


def uv_islands(V, VT, F, G):
    body = [i for i, g in enumerate(G) if g == 'body']
    par = list(range(len(VT)))
    def f(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    for i in body:
        t = F[i][1]
        for k in range(1, len(t)):
            a, b = f(t[0]), f(t[k])
            if a != b:
                par[a] = b
    isl = {}
    for i in body:
        isl.setdefault(f(F[i][1][0]), []).append(i)
    out = []
    for fs in isl.values():
        vt = np.array([VT[j] for i in fs for j in F[i][1]]); vv = np.array([V[j] for i in fs for j in F[i][0]])
        out.append({'faces': fs, 'uv0': vt.min(0), 'uv1': vt.max(0), 'p0': vv.min(0), 'p1': vv.max(0)})
    return out


def remap_uv(uv, src, slot):
    """uv in [src u0,v0,u1,v1] -> atlas uv for slot (x,y,w,h) (canvas top-left, texture flipY)"""
    u0, v0, u1, v1 = src
    x, y, w, h = slot
    px = x + (uv[:, 0] - u0) / (u1 - u0) * w
    py = y + (v1 - uv[:, 1]) / (v1 - v0) * h
    return np.stack([px / A, 1 - py / A], 1)


# ------------------------------------------------------------------ the parts
class Part:
    def __init__(self, name, pos, uv, tris, base_idx=None, clo=None, reg=0):
        self.name, self.pos, self.uv, self.tris = name, pos, uv, tris
        self.base_idx, self.clo, self.reg = base_idx, clo, reg
        self.extra = {}
        self.deltas = {}  # morph index -> dense (n,3)


def morph_deltas(part, Ds):
    for mi, D in enumerate(Ds):
        if D is None:
            continue
        if part.base_idx is not None:
            d = D[part.base_idx]
        elif part.clo is not None:
            d = fit_delta(part.clo, D)
        else:
            continue
        if part.name == 'hand':
            d = d @ part.extra['R'].T * part.extra['scale']
        if np.abs(d).max() > 2e-4:
            part.deltas[mi] = d


def main():
    prev = None
    if '--preview' in sys.argv:
        prev = sys.argv[sys.argv.index('--preview') + 1]
        os.makedirs(prev, exist_ok=True)
    ensure_inputs()
    os.makedirs(OUT, exist_ok=True)
    V, VT, F, G = load_obj(os.path.join(CACHE, 'base.obj'))
    nv = len(V)
    log('hm08', nv, 'verts', len(F), 'faces')
    Ds = [morph_dense(files, nv) for _, files in MORPHS]
    Ds = [D if np.abs(D).max() > 0 else None for D in Ds]
    isl = uv_islands(V, VT, F, G)
    def pick(fn):
        r = [i for i in isl if fn(i)]
        assert len(r) >= 1, 'island not found'
        return r
    head = pick(lambda i: i['uv0'][0] > 0.6 and i['uv0'][1] > 0.1 and i['p0'][1] > 5.5)[0]
    mouth = pick(lambda i: i['uv0'][0] > 0.7 and i['uv1'][1] < 0.2 and i['p0'][1] > 5.5)[0]
    pockets = pick(lambda i: i['uv1'][0] < 0.2 and i['uv0'][1] > 0.5 and i['p0'][1] > 6.5)
    handI = pick(lambda i: i['p0'][0] > 3 and i['p0'][1] > 0)[0]
    bodyI = max(isl, key=lambda i: len(i['faces']))
    neckF = [fi for fi in bodyI['faces'] if min(V[v][1] for v in F[fi][0]) > 6.02]
    nt = np.array([VT[j] for fi in neckF for j in F[fi][1]])
    neck = {'faces': neckF, 'uv0': nt.min(0), 'uv1': nt.max(0)}
    parts = {}

    # ---- head: decimate the face-weighted head + mouth bag + eye pockets
    faces = head['faces'] + neck['faces'] + mouth['faces'] + sum((p['faces'] for p in pockets), [])
    sub = np.array([0] * len(head['faces']) + [1] * len(mouth['faces']) + [2] * sum(len(p['faces']) for p in pockets))
    pv, pt, tris = build_part(V, VT, F, faces)
    vsub = np.zeros(len(pv), int)
    # sub-region per vertex from its uv island
    uvs = VT[pt]
    inb = lambda uv, isl_: (uv[:, 0] >= isl_['uv0'][0] - 1e-6) & (uv[:, 0] <= isl_['uv1'][0] + 1e-6) & (uv[:, 1] >= isl_['uv0'][1] - 1e-6) & (uv[:, 1] <= isl_['uv1'][1] + 1e-6)
    vsub[inb(uvs, mouth)] = 1
    for p in pockets:
        vsub[inb(uvs, p)] = 2
    nkv = set((a, b) for fi in neck['faces'] for a, b in zip(*F[fi]))
    vsub[np.array([(a, b) in nkv for a, b in zip(pv, pt)])] = 3
    P = V[pv]
    ext = P.max(0) - P.min(0)
    # face weight: eyes, nose, mouth, ears dense; scalp/back/neck coarse
    eyeC = np.array([0.308, 7.284, 1.245])
    fw = np.full(len(pv), 0.6)
    front = (P[:, 2] > 0.55) & (P[:, 1] > 6.45) & (P[:, 1] < 7.75)
    fw[front] = 2.2
    ear = (np.abs(P[:, 0]) > 0.62) & (P[:, 1] > 6.75) & (P[:, 1] < 7.55)
    fw[ear] = 1.6
    fw[(vsub == 1) | (vsub == 2)] = 0.8
    fw[vsub == 3] = 0.5
    attr = np.concatenate([uvs * 1.0, ((P - P.min(0)) / ext.max()) * fw[:, None]], 1)
    # explicit budgets in three passes (meshopt vertex locks): mouth bag + eye pockets (~80 tris), skull/neck
    # (~330), then the face and ears (the rest of ~1000)
    face = fw >= 1.6
    inner = (vsub == 1) | (vsub == 2)
    skull = ~face & ~inner
    W5 = [0.6, 0.6, 1, 1, 1]
    def cnt(t, m):
        return int(m[t].all(1).sum())
    t1 = simplify(P, tris, len(tris) - cnt(tris, inner) + 60, attr, W5, (~inner).astype(np.uint8), ['LockBorder'])
    t1 = simplify(P, t1, len(t1) - cnt(t1, skull) + 250, attr, W5, (~skull).astype(np.uint8), ['LockBorder'])
    t2 = simplify(P, t1, 1000, attr, W5, (~face).astype(np.uint8), ['LockBorder'])
    t2, (pv2, pt2, vsub2), used = compact(t2, pv, pt, vsub)
    log('head', len(tris), '->', len(t2), 'tris', len(pv2), 'verts')
    # atlas uvs by island
    uv = np.zeros((len(pv2), 2))
    m0, m1, m2 = vsub2 == 0, vsub2 == 1, vsub2 == 2
    hsrc = (*head['uv0'], *head['uv1'])
    msrc = (*mouth['uv0'], *mouth['uv1'])
    p0 = np.min([p['uv0'] for p in pockets], 0); p1 = np.max([p['uv1'] for p in pockets], 0)
    psrc = (*p0, *p1)
    uv[m0] = remap_uv(VT[pt2[m0]], hsrc, SLOT['head'])
    uv[m1] = remap_uv(VT[pt2[m1]], msrc, SLOT['mouth'])
    uv[m2] = remap_uv(VT[pt2[m2]], psrc, SLOT['pocket'])
    m3 = vsub2 == 3
    nsrc = (*neck['uv0'], *neck['uv1'])
    uv[m3] = remap_uv(VT[pt2[m3]], nsrc, SLOT['neck'])
    hp = Part('head', V[pv2], uv, t2, base_idx=pv2)
    uvF = np.zeros((len(pv), 2))
    for code, key, sl in ((0, None, 'head'), (1, None, 'mouth'), (2, None, 'pocket'), (3, None, 'neck')):
        mm = vsub == code
        srcr = {0: hsrc, 1: msrc, 2: psrc, 3: nsrc}[code]
        uvF[mm] = remap_uv(VT[pt[mm]], srcr, SLOT[sl])
    hiT = tris[~np.isin(vsub[tris], (1, 2)).any(1)]
    loT = t2[~np.isin(vsub2[t2], (1, 2)).any(1)]
    BAKE.append((V[pv], pv, uvF, hiT, V[pv2], pv2, uv, loT))
    hp.extra['sub'] = vsub2
    parts['head'] = hp
    src = {'head': hsrc, 'mouth': msrc, 'pocket': psrc, 'neck': nsrc}
    src_isl = {'head': [head], 'mouth': [mouth], 'pocket': pockets, 'neck': [neck]}

    # ---- hand (left, hm08 +x), re-framed into the Limbo hand frame
    pv, pt, tris = build_part(V, VT, F, handI['faces'])
    Ph = V[pv]
    bd = border_verts(tris, len(pv))
    wrist = Ph[bd].mean(0)
    dist = np.linalg.norm(Ph - wrist, axis=1)
    tip = Ph[np.argmax(dist)]
    d = (tip - wrist) / np.linalg.norm(tip - wrist)
    # thumb: the far cluster off the finger axis on the palm plane
    rel = Ph - wrist
    along = rel @ d
    perp = rel - along[:, None] * d[None]
    cov = np.cov(perp.T)
    w_, v_ = np.linalg.eigh(cov)
    nrm = v_[:, 0]  # palm normal (thinnest)
    side = v_[:, 2]
    sel = (along > 0.15 * along.max()) & (along < 0.6 * along.max())
    s_off = perp[sel] @ side
    thumb_dir = side if s_off.max() > -s_off.min() else -side
    Yc = -d
    Zc = thumb_dir - (thumb_dir @ Yc) * Yc
    Zc /= np.linalg.norm(Zc)
    Xc = np.cross(Yc, Zc)
    R = np.stack([Xc, Yc, Zc])  # rows: canonical axes in hm08 space
    L = along.max()
    hc = (rel @ R.T) / L  # canonical, unit length wrist -> middle tip
    t2 = simplify(hc, tris, 300, np.concatenate([VT[pt], hc], 1), [0.5, 0.5, 0.6, 0.6, 0.6], None, ['LockBorder'])
    t2, (pv2, pt2), used = compact(t2, pv, pt)
    hc2 = (V[pv2] - wrist) @ R.T / L
    hsrcH = (*handI['uv0'], *handI['uv1'])
    hpart = Part('hand', hc2, remap_uv(VT[pt2], hsrcH, SLOT['hand']), t2, base_idx=pv2)
    BAKE.append((V[pv], pv, remap_uv(VT[pt], hsrcH, SLOT['hand']), tris, V[pv2], pv2, hpart.uv, t2))
    hpart.extra.update(R=R, scale=1.0 / L)
    # skin weights: hand / fing1 / fing2 / thumb (canonical y: wrist 0 .. tip -1)
    y = hc2[:, 1]; z = hc2[:, 2]; xx = hc2[:, 0]
    thumb = (z > 0.16) & (y < -0.12) & (y > -0.75)
    # grow thumb region along connectivity from its tip
    sm = lambda a, b, t: np.clip((t - a) / (b - a), 0, 1)
    w_f1 = sm(-0.42, -0.52, y) * (1 - sm(-0.66, -0.74, y))
    w_f2 = sm(-0.66, -0.74, y)
    w_h = 1 - w_f1 - w_f2
    w_t = np.where(thumb, sm(-0.2, -0.36, y) * sm(0.12, 0.2, z), 0)
    W = np.stack([w_h, w_f1, w_f2, w_t], 1)
    W[thumb, 1:3] = 0
    W[:, 0] = np.maximum(0, 1 - W[:, 1:].sum(1))
    hpart.extra['w'] = W
    parts['hand'] = hpart
    log('hand', len(tris), '->', len(t2), 'tris')
    src_isl['hand'] = [handI]

    # ---- proxies
    def proxy(path_obj, path_clo):
        pV, pVT, pF, _ = load_obj(path_obj)
        clo = load_mhclo(path_clo)
        assert len(clo[0]) == len(pV), (path_obj, len(clo[0]), len(pV))
        pos = fit(clo, V)
        pv, pt, tris = build_part(pos, pVT, pF, range(len(pF)))
        return pos, pVT, pv, pt, tris, clo

    def sub_clo(clo, idx):
        return (clo[0][idx], clo[1][idx], clo[2][idx], clo[3])

    # eyes (both)
    pos, pVT, pv, pt, tris, clo = proxy(os.path.join(X, 'eyes/low-poly/low-poly.obj'), os.path.join(X, 'eyes/low-poly/low-poly.mhclo'))
    parts['eyes'] = Part('eyes', pos[pv], remap_uv(pVT[pt], (0, 0, 1, 1), SLOT['eye']), tris, clo=sub_clo(clo, pv), reg=1)
    # lashes
    pos, pVT, pv, pt, tris, clo = proxy(os.path.join(X, 'eyelashes/eyelashes01/eyelashes01.obj'), os.path.join(X, 'eyelashes/eyelashes01/eyelashes01.mhclo'))
    u = pVT[pt]
    lsrc = (u[:, 0].min(), u[:, 1].min(), u[:, 0].max(), u[:, 1].max())
    n0 = len(tris)
    t2 = simplify(pos[pv], tris, 180, u, [2.0, 2.0], None, [], err=0.02)
    t2, (pv2, pt2), _ = compact(t2, pv, pt)
    parts['lashes'] = Part('lashes', pos[pv2], remap_uv(pVT[pt2], lsrc, SLOT['lash']), t2, clo=sub_clo(clo, pv2), reg=5)
    src['lash'] = lsrc
    log('lashes', n0, '->', len(t2))
    # brows
    for k, b in BROWS.items():
        pos, pVT, pv, pt, tris, clo = proxy(os.path.join(X, 'eyebrows/%s/%s.obj' % (b, b)), os.path.join(X, 'eyebrows/%s/%s.mhclo' % (b, b)))
        u = pVT[pt]
        bs = (u[:, 0].min(), u[:, 1].min(), u[:, 0].max(), u[:, 1].max())
        parts['brow_' + k] = Part('brow_' + k, pos[pv], remap_uv(u, bs, SLOT['brow_' + k]), tris, clo=sub_clo(clo, pv), reg=4)
        src['brow_' + k] = bs
    # teeth (decimated)
    pos, pVT, pv, pt, tris, clo = proxy(os.path.join(X, 'teeth/teeth_base/teeth_base.obj'), os.path.join(X, 'teeth/teeth_base/teeth_base.mhclo'))
    n0 = len(tris)
    tz = pos[pv][tris].mean(1)[:, 2]
    tris = tris[tz > tz.max() - 0.3]  # only the teeth a smile shows: incisors, canines, premolars
    for e_ in (0.05, 0.1, 0.2, 0.4):
        t2 = simplify(pos[pv], tris, 120, np.concatenate([pVT[pt]], 1), [0.3, 0.3], None, ['Prune'], err=e_)
        if len(t2) <= 140:
            break
    t2, (pv2, pt2), _ = compact(t2, pv, pt)
    u = pVT[pt2]
    tsrc = (0, 0, 1, 1)
    parts['teeth'] = Part('teeth', pos[pv2], remap_uv(u, tsrc, SLOT['teeth']), t2, clo=sub_clo(clo, pv2), reg=2)
    log('teeth', n0, '->', len(t2))

    # ---- hair styles
    hairs = {}
    for hs, budget in HAIRS.items():
        d = os.path.join(X, 'hair', hs)
        pos, pVT, pv, pt, tris, clo = proxy(os.path.join(d, hs + '.obj'), os.path.join(d, hs + '.mhclo'))
        P_ = pos[pv]
        ex = (P_.max(0) - P_.min(0)).max()
        for e_ in (0.03, 0.06, 0.12, 0.25, 0.5):
            t2 = simplify(P_, tris, budget, np.concatenate([pVT[pt], (P_ - P_.min(0)) / ex], 1), [1.2, 1.2, 0.5, 0.5, 0.5], None, ['Prune'], err=e_)
            if len(t2) <= budget * 1.08:
                break
        t2, (pv2, pt2), _ = compact(t2, pv, pt)
        hp_ = Part('hair_' + hs, pos[pv2], pVT[pt2].copy(), t2, clo=sub_clo(clo, pv2), reg=6)
        hairs[hs] = hp_
        log('hair', hs, len(tris), '->', len(t2))

    # ---- landmarks (hm08, neutral)
    Hp = parts['head'].pos
    land = {
        'crown': float(V[:, 1][np.array(sorted(set(v for i in head['faces'] for v in F[i][0])))].max()),
        'eyeL': V[[v for i, g in enumerate(G) if g == 'helper-l-eye' for v in F[i][0]]].mean(0).tolist(),
        'eyeR': V[[v for i, g in enumerate(G) if g == 'helper-r-eye' for v in F[i][0]]].mean(0).tolist(),
        'teeth': V[[v for i, g in enumerate(G) if g == 'helper-upper-teeth' for v in F[i][0]]].mean(0).tolist(),
    }
    hv = np.array(sorted(set(v for i in head['faces'] for v in F[i][0])))
    Pv = V[hv]
    prof = Pv[np.abs(Pv[:, 0]) < 0.03]
    chinC = prof[(prof[:, 2] > 1.1)]
    land['chin'] = float(chinC[:, 1].min())
    land['chinZ'] = float(chinC[np.argmin(chinC[:, 1]), 2])
    land['noseZ'] = float(prof[:, 2].max())
    eyeband = Pv[np.abs(Pv[:, 1] - 7.3) < 0.08]
    land['backZ'] = float(eyeband[:, 2].min())
    land['frontZ'] = float(eyeband[np.abs(eyeband[:, 0]) < 0.05][:, 2].max())
    tb = Pv[np.abs(Pv[:, 1] - 7.7) < 0.08]
    land['halfW'] = float(np.abs(tb[tb[:, 2] < 0.9][:, 0]).max())
    land['neckBot'] = float(V[np.unique(np.array([F[fi][0] for fi in neck['faces']]).ravel()), 1].min())
    land['mouthY'] = float(land['teeth'][1])
    log('landmarks', json.dumps({k: (round(v, 3) if isinstance(v, float) else [round(x, 3) for x in v]) for k, v in land.items()}))

    # ---- beards (cards on the face surface)
    beards = make_beards(V, F, head, land, Ds)
    for b in beards.values():
        parts[b.name] = b

    # ---- head vertex masks: scalp (hair stubble) and beard zone (stubble)
    hp.extra['scalp'] = scalp_mask(hp.pos, land)
    hp.extra['beard'] = beard_zone(hp.pos, land, 'full')
    hp.extra['sun'] = sun_mask(hp.pos, land)

    # ---- deltas
    for p in list(parts.values()) + list(hairs.values()):
        if p.name.startswith('beard_'):
            continue  # beards carry their own deltas
        morph_deltas(p, Ds)
    write_all(parts, hairs, land)
    bake_atlases(src, src_isl, V, VT, F)
    bake_hair(hairs)
    if prev:
        preview(parts, hairs, prev, land)
    log('done')


# ------------------------------------------------------------------ masks
def scalp_mask(P, land):
    # above a hairline that runs from the forehead (eye + 0.55 dm) down to the nape behind the ears
    y, z = P[:, 1], P[:, 2]
    line = 7.78 - 0.55 * np.clip((land['frontZ'] - z) / 1.6, 0, 1) - 0.62 * np.clip((0.2 - z) / 1.0, 0, 1)
    m = np.clip((y - line) / 0.12, 0, 1)
    ear = (np.abs(P[:, 0]) > 0.62) & (y < 7.55) & (z > -0.2) & (z < 0.6)
    m[ear] *= 0.0
    return m


def sun_mask(P, land):
    """where weather and sun mark a face: nose, cheekbones, forehead, ear rims (0..1 per head vertex)"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ey = land['eyeL'][1]
    g = lambda cx, cy, cz, r: np.exp(-((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (r * r))
    m = 1.0 * g(0, ey - 0.3, land['noseZ'], 0.3)
    m += 0.8 * (g(0.42, ey - 0.3, 1.2, 0.3) + g(-0.42, ey - 0.3, 1.2, 0.3))
    m += 0.55 * np.clip((y - (ey + 0.3)) / 0.25, 0, 1) * np.clip((ey + 1.05 - y) / 0.3, 0, 1) * np.clip((z - 0.85) / 0.3, 0, 1)
    m += 0.6 * (np.abs(x) > 0.66) * np.clip((y - (ey - 0.2)) / 0.4, 0, 1) * np.clip((0.55 - np.abs(z - 0.1)) / 0.3, 0, 1)
    return np.clip(m, 0, 1)


def beard_zone(P, land, style):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    eye = land['eyeL'][1]
    mouthY = land['mouthY'] - 0.04
    ax = np.abs(x)
    m = np.zeros(len(P))
    # cheeks below the cheekbone and the jaw, in front of the ears, plus the throat under the chin
    cheek_top = eye - 0.42 - 0.25 * np.clip(0.3 - ax, 0, 0.3) / 0.3
    face = (y < cheek_top) & (z > 0.05 + 0.1 * (y < land['chin']))
    m[face] = 1
    m *= np.clip((cheek_top - y) / 0.12, 0, 1)
    # not on the lips
    lips = (ax < 0.27) & (np.abs(y - mouthY) < 0.09) & (z > 1.15)
    m[lips] = 0
    # throat fades out
    m *= np.clip((y - (land['chin'] - 0.45)) / 0.25, 0, 1)
    if style == 'moustache':
        m *= ((y > mouthY) & (y < mouthY + 0.28) & (ax < 0.36)).astype(float)
    elif style == 'goatee':
        m *= (((ax < 0.25) & (y < mouthY + 0.25)) | ((ax < 0.33) & (y > mouthY) & (y < mouthY + 0.28))).astype(float)
    elif style == 'soul':
        m *= ((ax < 0.08) & (y < mouthY - 0.08) & (y > mouthY - 0.26)).astype(float)
    elif style == 'chops':
        m *= ((ax > 0.38) & (y > land['chin'] + 0.1)).astype(float)
    elif style == 'strap':
        m *= (((ax > 0.4) | (y < land['chin'] + 0.12)) & (y > land['chin'] - 0.25)).astype(float)
    return m


# ------------------------------------------------------------------ beards
def make_beards(V, F, head, land, Ds):
    """grow strand cards on the hm08 face surface; returns Part per style (pos, uv into the beard slots, deltas)"""
    # full-res head triangles
    tris = []
    for fi in head['faces']:
        vi = F[fi][0]
        tris.append(vi[:3])
        if len(vi) == 4:
            tris.append([vi[0], vi[2], vi[3]])
    tris = np.array(tris)
    a, b, c = V[tris[:, 0]], V[tris[:, 1]], V[tris[:, 2]]
    n = np.cross(b - a, c - a)
    area = np.linalg.norm(n, axis=1) * 0.5
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    cen = (a + b + c) / 3
    styles = {
        'full': dict(zone='full', count=150, length=(0.16, 0.34), width=(0.16, 0.24), droop=0.75, slot='beard', seg=2),
        'long': dict(zone='full', count=115, length=(0.3, 1.15), width=(0.26, 0.38), droop=1.0, slot='beard2', seg=3, chinlong=True),
        'braided': dict(zone='full', count=120, length=(0.16, 0.34), width=(0.11, 0.16), droop=0.8, slot='beard', seg=2, braid=True),
        'moustache': dict(zone='moustache', count=40, length=(0.12, 0.22), width=(0.09, 0.13), droop=0.55, slot='beard', seg=2),
        'handlebar': dict(zone='moustache', count=44, length=(0.14, 0.3), width=(0.09, 0.13), droop=0.2, slot='beard', seg=3, curl=True),
        'goatee': dict(zone='goatee', count=60, length=(0.14, 0.3), width=(0.1, 0.14), droop=0.8, slot='beard', seg=2),
        'chops': dict(zone='chops', count=70, length=(0.14, 0.26), width=(0.11, 0.15), droop=0.7, slot='beard', seg=2),
        'soul': dict(zone='soul', count=10, length=(0.1, 0.16), width=(0.07, 0.1), droop=0.6, slot='beard', seg=2),
        'strap': dict(zone='strap', count=70, length=(0.1, 0.18), width=(0.1, 0.14), droop=0.6, slot='beard', seg=2),
    }
    out = {}
    nv = len(V)
    for name, st in styles.items():
        rng = np.random.default_rng(sum(ord(ch) * 31 ** i for i, ch in enumerate(name)) % 2**32)
        zone = beard_zone(cen, land, st['zone'])
        p = area * zone
        if p.sum() <= 0:
            continue
        p /= p.sum()
        picks = rng.choice(len(tris), size=st['count'], p=p)
        pos, uv, idx, bary_t, bary_w, wpos = [], [], [], [], [], []
        sx, sy, sw, sh = SLOT[st['slot']]
        for k, ti in enumerate(picks):
            r1, r2 = rng.random(), rng.random()
            if r1 + r2 > 1:
                r1, r2 = 1 - r1, 1 - r2
            bw = np.array([1 - r1 - r2, r1, r2])
            root = bw @ V[tris[ti]]
            nn = n[ti]
            ln = rng.uniform(*st['length'])
            wd = rng.uniform(*st['width'])
            if st.get('chinlong'):
                # long under the chin and jaw, short on the cheeks
                low = np.clip((land['mouthY'] - root[1]) / 0.5, 0, 1)
                # ... and longest at the middle, so the beard ends in a rounded point rather than a straight fringe
                mid = np.clip(1 - abs(root[0]) / 0.75, 0.15, 1) ** 0.6
                ln = 0.18 + (ln - 0.18) * low ** 0.7 * mid
            down = np.array([0, -1, 0.0])
            g = st['droop']
            # growth: out of the skin, then falling down/forward
            d0 = nn * (1 - g) + down * g + np.array([0, 0, 0.25]) * g
            d0 /= np.linalg.norm(d0)
            side = np.cross(d0, nn)
            if np.linalg.norm(side) < 1e-3:
                side = np.array([1.0, 0, 0])
            side /= np.linalg.norm(side)
            # cards lie along the surface: the width axis is the surface tangent across the growth direction
            if st.get('curl'):
                side = np.array([1.0, 0, 0])
            seg = st['seg']
            cu = rng.uniform(0, 1 - 0.34)
            base = len(pos)
            pts = [root - nn * 0.01]
            dirv = d0.copy()
            for s in range(1, seg + 1):
                t = s / seg
                if st.get('curl'):
                    sgn = 1 if root[0] > 0 else -1
                    dirv = np.array([sgn * (0.4 + 0.9 * t), -0.4 + 0.9 * t * t, 0.15])
                    dirv /= np.linalg.norm(dirv)
                else:
                    dirv = dirv * 0.7 + down * 0.3 * g
                    dirv /= np.linalg.norm(dirv)
                pts.append(pts[-1] + dirv * ln / seg)
            for s, q in enumerate(pts):
                t = s / seg
                hw = wd * 0.5 * (1 - 0.45 * t)
                q2 = q + nn * 0.012 * t * ln
                for e in (-1, 1):
                    pos.append(q2 + side * hw * e)
                    uv.append([(sx + (cu + (0.17 + 0.17 * e)) * sw) / A, 1 - (sy + t * sh) / A])
                    bary_t.append(tris[ti]); bary_w.append(bw)
            for s in range(seg):
                i0 = base + s * 2
                idx += [[i0, i0 + 1, i0 + 3], [i0, i0 + 3, i0 + 2]]
        if st.get('braid'):
            # a braid hanging from the chin: crossed cards twisting down
            root = np.array([0.0, land['chin'] + 0.02, land['chinZ'] + 0.05])
            segs, L = 9, 1.1
            for s in range(segs):
                y0 = root[1] - s * L / segs
                for cross in (0, 1):
                    ang = s * 0.9 + cross * math.pi / 2
                    ax_ = np.array([math.cos(ang), 0, math.sin(ang)])
                    wv = 0.11 * (1 - 0.35 * s / segs)
                    base = len(pos)
                    for yy, t in ((y0, 0.0), (y0 - L / segs * 1.05, 1.0)):
                        for e in (-1, 1):
                            q = np.array([0, yy, root[2] + 0.06 * s / segs]) + ax_ * wv * e
                            pos.append(q)
                            uv.append([(sx + (0.36 + 0.14 * e + 0.0) * sw) / A, 1 - (sy + (0.2 + 0.5 * t) * sh) / A])
                            bary_t.append(tris[0]); bary_w.append(np.array([0, 0, 0.0]))
                    idx += [[base, base + 1, base + 3], [base, base + 3, base + 2]]
        pos = np.array(pos); uv = np.array(uv); idx = np.array(idx)
        part = Part('beard_' + name, pos, uv, idx, reg=7)
        bt = np.array(bary_t); bw = np.array(bary_w)
        # every card vertex follows its root on the face (identity + expression)
        chin_w = None
        for mi, D in enumerate(Ds):
            if D is None:
                continue
            dd = (D[bt] * bw[:, :, None]).sum(1)
            if np.abs(dd).max() > 2e-4:
                part.deltas[mi] = dd
        # braid follows the chin
        if st.get('braid'):
            chin_i = np.argmin(np.where(np.abs(V[:, 0]) < 0.03, np.abs(V[:, 1] - land['chin']) + np.abs(V[:, 2] - land['chinZ']), 9))
            bm = bw.sum(1) == 0
            for mi, D in enumerate(Ds):
                if D is None:
                    continue
                dc = D[chin_i]
                if np.abs(dc).max() > 2e-4:
                    part.deltas.setdefault(mi, np.zeros((len(pos), 3)))[bm] = dc
        out[name] = part
        log('beard', name, len(idx), 'tris')
    return out


# ------------------------------------------------------------------ output
class Bin:
    def __init__(self):
        self.chunks, self.off = [], 0
    def add(self, arr):
        b = arr.tobytes()
        pad = (-len(b)) % 4
        o = self.off
        self.chunks.append(b + b'\0' * pad)
        self.off += len(b) + pad
        return o
    def bytes(self):
        return b''.join(self.chunks)


def part_json(p, B):
    n = len(p.pos)
    j = {'n': n, 'pos': B.add(p.pos.astype(np.float32)), 'uv': B.add(p.uv.astype(np.float32)),
         'idx': B.add(p.tris.astype(np.uint16).ravel()), 'ni': int(p.tris.size), 'reg': p.reg, 'morph': []}
    for mi, d in sorted(p.deltas.items()):
        nz = np.where(np.abs(d).max(1) > 2e-4)[0]
        q = np.clip(np.round(d[nz] * Q), -32767, 32767).astype(np.int16)
        j['morph'].append([mi, int(len(nz)), B.add(nz.astype(np.uint16)), B.add(q.ravel())])
    if 'sub' in p.extra:
        j['sub'] = B.add(p.extra['sub'].astype(np.uint8))
    if 'scalp' in p.extra:
        j['scalp'] = B.add(np.round(p.extra['scalp'] * 255).astype(np.uint8))
        j['beard'] = B.add(np.round(p.extra['beard'] * 255).astype(np.uint8))
        j['sun'] = B.add(np.round(p.extra['sun'] * 255).astype(np.uint8))
    if 'w' in p.extra:
        j['w'] = B.add(np.round(p.extra['w'] * 255).astype(np.uint8).ravel())
    return j


def write_all(parts, hairs, land):
    B = Bin()
    js = {'v': 1, 'q': Q, 'morphs': [m[0] for m in MORPHS], 'ident': len(IDENT), 'land': land,
          'skins': list(SKINS.keys()), 'parts': {}, 'hair': {}, 'atlas': A}
    for k, p in parts.items():
        js['parts'][k] = part_json(p, B)
    open(os.path.join(OUT, 'hd.bin'), 'wb').write(B.bytes())
    for k, p in hairs.items():
        hb = Bin()
        hj = part_json(p, hb)
        open(os.path.join(OUT, 'hair_%s.bin' % k), 'wb').write(hb.bytes())
        js['hair'][k] = hj
    json.dump(js, open(os.path.join(OUT, 'hd.json'), 'w'), separators=(',', ':'))
    log('hd.bin', B.off // 1024, 'KB')


# ------------------------------------------------------------------ textures
def srgb2lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def island_mask(isls, V, VT, F, size, src):
    """rasterise the uv triangles of islands into a mask over the src uv rect at `size`"""
    W, H = size
    u0, v0, u1, v1 = src
    m = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(m)
    for isl in isls:
        for fi in isl['faces']:
            t = F[fi][1]
            pts = [((VT[j][0] - u0) / (u1 - u0) * W, (v1 - VT[j][1]) / (v1 - v0) * H) for j in t]
            d.polygon(pts, fill=255)
    return np.array(m.filter(ImageFilter.MaxFilter(3))) > 0


def dilate(img, mask, it=24):
    """push island colours outward (mip-safe borders)"""
    img = img.copy(); m = mask.copy()
    for _ in range(it):
        acc = np.zeros_like(img); cnt = np.zeros(m.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            mm = np.roll(m, (dy, dx), (0, 1)); ii = np.roll(img, (dy, dx), (0, 1))
            acc += ii * mm[..., None]; cnt += mm
        grow = (~m) & (cnt > 0)
        img[grow] = acc[grow] / cnt[grow][:, None]
        m = m | grow
    return img


def fill(img, mask):
    """pull-push: fill everything outside mask with a smooth extension of the inside (no background bleeds)"""
    pyr = []
    I = img * mask[..., None]; M = mask.astype(float)
    while True:
        pyr.append((I, M))
        if M.shape[0] <= 1 and M.shape[1] <= 1:
            break
        H, W = M.shape
        H2, W2 = (H + 1) // 2, (W + 1) // 2
        I2 = np.zeros((H2 * 2, W2 * 2, I.shape[2])); I2[:H, :W] = I
        M2 = np.zeros((H2 * 2, W2 * 2)); M2[:H, :W] = M
        I = I2.reshape(H2, 2, W2, 2, -1).sum((1, 3)); M = M2.reshape(H2, 2, W2, 2).sum((1, 3))
    C = pyr[-1][0] / np.maximum(pyr[-1][1], 1e-9)[..., None]
    for I, M in reversed(pyr[:-1]):
        H, W = M.shape
        up = np.repeat(np.repeat(C, 2, 0), 2, 1)[:H, :W]
        own = I / np.maximum(M, 1e-9)[..., None]
        a = np.clip(M, 0, 1)[..., None]
        C = own * a + up * (1 - a)
    return C


def blur(a, r):
    im = Image.fromarray(np.clip(a * 255 / max(1e-6, a.max()), 0, 255).astype(np.uint8)) if False else None
    # separable box blur x3 ~ gaussian
    out = a.astype(float)
    k = max(1, int(r))
    for _ in range(3):
        c = np.cumsum(np.pad(out, ((0, 0), (k, k)), mode='edge'), 1)
        out = (c[:, 2 * k:] - np.concatenate([np.zeros((out.shape[0], 1)), c[:, :-2 * k - 1]], 1)) / (2 * k + 1)
        c = np.cumsum(np.pad(out, ((k, k), (0, 0)), mode='edge'), 0)
        out = (c[2 * k:, :] - np.concatenate([np.zeros((1, out.shape[1])), c[:-2 * k - 1, :]], 0)) / (2 * k + 1)
    return out


def normal_from(lum, strength):
    h = (blur(lum, 1) - blur(lum, 5)) + 0.6 * (blur(lum, 2) - blur(lum, 16))
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5


def crop_uv(img, src):
    W, H = img.size
    u0, v0, u1, v1 = src
    return img.crop((int(u0 * W), int((1 - v1) * H), int(math.ceil(u1 * W)), int(math.ceil((1 - v0) * H))))


def vnormals(P, base, T):
    """smooth vertex normals welded over uv seams (by hm08 index)"""
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    acc = np.zeros((int(base.max()) + 1, 3))
    for k in range(3):
        np.add.at(acc, base[T[:, k]], fn)
    n = acc[base]
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def raster(uv, T, vals, out, cov, tid=None):
    """rasterise per-vertex vals over atlas uv triangles into out (A,A,k)"""
    px = np.stack([uv[:, 0] * A, (1 - uv[:, 1]) * A], 1)
    for ti, t in enumerate(T):
        p = px[t]
        x0, y0 = np.maximum(np.floor(p.min(0)).astype(int) - 1, 0)
        x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int) + 1, A - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(d) < 1e-12:
            continue
        l0 = ((p[1, 1] - p[2, 1]) * (xs - p[2, 0]) + (p[2, 0] - p[1, 0]) * (ys - p[2, 1])) / d
        l1 = ((p[2, 1] - p[0, 1]) * (xs - p[2, 0]) + (p[0, 0] - p[2, 0]) * (ys - p[2, 1])) / d
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not m.any():
            continue
        v = l0[..., None] * vals[t[0]] + l1[..., None] * vals[t[1]] + l2[..., None] * vals[t[2]]
        yi, xi = (ys[m] - 0.5).astype(int), (xs[m] - 0.5).astype(int)
        out[yi, xi] = v[m]
        cov[yi, xi] = True
        if tid is not None:
            tid[yi, xi] = ti


def bake_geo_normals():
    """tangent-space normals of the full-res hm08 surface over the decimated one (same uv chart)"""
    out = np.zeros((A, A, 3)); out[..., 2] = 1
    cov = np.zeros((A, A), bool)
    for hiP, hiB, hiUV, hiT, loP, loB, loUV, loT in BAKE:
        nh = np.zeros((A, A, 3)); ch = np.zeros((A, A), bool)
        raster(hiUV, hiT, vnormals(hiP, hiB, hiT), nh, ch)
        nl = np.zeros((A, A, 3)); cl = np.zeros((A, A), bool); tid = -np.ones((A, A), int)
        raster(loUV, loT, vnormals(loP, loB, loT), nl, cl, tid)
        # per low triangle tangent frame (dP/du, dP/dv)
        p0, p1, p2 = loP[loT[:, 0]], loP[loT[:, 1]], loP[loT[:, 2]]
        u0, u1, u2 = loUV[loT[:, 0]], loUV[loT[:, 1]], loUV[loT[:, 2]]
        e1, e2 = p1 - p0, p2 - p0
        d1, d2 = u1 - u0, u2 - u0
        r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
        r = np.where(np.abs(r) < 1e-12, 1e-12, r)
        Tt = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / r[:, None]
        Bt = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / r[:, None]
        m = ch & cl & (tid >= 0)
        N = nl[m]; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        T = Tt[tid[m]]; B = Bt[tid[m]]
        T = T - N * (T * N).sum(1, keepdims=True); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-12
        B = B - N * (B * N).sum(1, keepdims=True) - T * (B * T).sum(1, keepdims=True); B /= np.linalg.norm(B, axis=1, keepdims=True) + 1e-12
        H = nh[m]; H /= np.linalg.norm(H, axis=1, keepdims=True) + 1e-12
        ts = np.stack([(H * T).sum(1), (H * B).sum(1), (H * N).sum(1)], 1)
        ts[:, 2] = np.maximum(ts[:, 2], 0.15)
        ts /= np.linalg.norm(ts, axis=1, keepdims=True)
        out[m] = ts
        cov |= m
    out = fill(out, cov)
    return out / (np.linalg.norm(out, axis=-1, keepdims=True) + 1e-12)


def strand_cards(img):
    """tall thin alpha components of a hair texture (loose strand cards) as RGBA float crops, root end up"""
    W0 = 512
    a = np.asarray(img.resize((W0, W0), Image.BILINEAR), float)[..., 3] / 255 > 0.3
    lab = np.zeros(a.shape, int)
    out = []
    n = 0
    full = np.asarray(img, float) / 255
    k = full.shape[0] / W0
    for y0 in range(W0):
        for x0 in range(W0):
            if not a[y0, x0] or lab[y0, x0]:
                continue
            n += 1
            st = [(y0, x0)]; lab[y0, x0] = n; pts = []
            while st:
                yy, xx = st.pop(); pts.append((yy, xx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    v, u = yy + dy, xx + dx
                    if 0 <= v < W0 and 0 <= u < W0 and a[v, u] and not lab[v, u]:
                        lab[v, u] = n; st.append((v, u))
            P = np.array(pts)
            y1, x1 = P.min(0); y2, x2 = P.max(0)
            hh, ww = y2 - y1 + 1, x2 - x1 + 1
            if hh < 40 or ww > 0.3 * hh or len(P) < 60:
                continue
            m = lab[y1:y2 + 1, x1:x2 + 1] == n
            m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((int(ww * k), int(hh * k)), Image.BILINEAR).filter(ImageFilter.MaxFilter(5)), float) / 255
            c = full[int(y1 * k):int(y1 * k) + m.shape[0], int(x1 * k):int(x1 * k) + m.shape[1]].copy()
            m = m[:c.shape[0], :c.shape[1]]
            c[..., 3] *= m
            top, bot = c[: c.shape[0] // 3, :, 3].sum(), c[-c.shape[0] // 3:, :, 3].sum()
            if bot > top:
                c = c[::-1]
            out.append(c)
    return out


def strand_sheet(strands, w, h, rng, count, hr):
    """a card texture of overlapping strands hanging from the top edge: grey detail (tinted per character) + alpha"""
    S = 3
    acc = np.zeros((h * S, w * S, 3)); al = np.zeros((h * S, w * S))
    for i in range(count):
        c = strands[rng.integers(len(strands))]
        th = int(h * S * rng.uniform(*hr))
        tw = max(6, int(c.shape[1] * th / c.shape[0] * rng.uniform(0.9, 1.6)))
        im = Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((tw, th), Image.LANCZOS)
        if rng.random() < 0.5:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        q = np.asarray(im, float) / 255
        x0 = int((i + rng.uniform(-0.4, 0.4)) / count * w * S - tw / 2) % (w * S)
        y0 = int(rng.uniform(0, 0.06) * h * S)
        for part in ((x0, 0, min(tw, w * S - x0)), (0, w * S - x0, tw - (w * S - x0))):
            dx, sx_, n_ = part
            if n_ <= 0:
                continue
            sl = q[: h * S - y0, sx_:sx_ + n_]
            a_ = sl[..., 3]
            dst = (slice(y0, y0 + sl.shape[0]), slice(dx, dx + n_))
            acc[dst] = acc[dst] * (1 - a_[..., None]) + srgb2lin(sl[..., :3]) * a_[..., None]
            al[dst] = al[dst] * (1 - a_) + a_
    rgb = acc / np.maximum(al, 1e-4)[..., None]
    rgb = np.stack([np.asarray(Image.fromarray(rgb[..., k].astype(np.float32), 'F').resize((w, h), Image.LANCZOS)) for k in range(3)], -1)
    al = np.asarray(Image.fromarray(al.astype(np.float32), 'F').resize((w, h), Image.LANCZOS))
    al = np.clip(al, 0, 1) * np.clip(np.linspace(1.5, 0.2, h), 0, 1)[:, None] ** 0.4
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    mean = (lum * al).sum() / max(1e-6, al.sum())
    d = np.clip((lum / max(mean, 1e-6)) ** 0.75, 0, 2.2)
    out = dilate(np.repeat(d[..., None], 3, -1), al > 0.02, 6)
    return out, al


def bake_atlases(src, src_isl, V, VT, F):
    geoN = bake_geo_normals()
    eye = Image.open(os.path.join(X, 'eyes/materials/brown_eye.png')).convert('RGBA')
    teeth = Image.open(os.path.join(X, 'teeth/teeth_base/teeth.png')).convert('RGBA')
    lash = Image.open(os.path.join(X, 'eyelashes/eyelashes01/eyelashes01.png')).convert('RGBA')
    longh = Image.open(os.path.join(X, 'hair/long01/long01_diffuse.png')).convert('RGBA')
    shorth = Image.open(os.path.join(X, 'hair/short02/short02_diffuse.png')).convert('RGBA')

    def card(img, slot, s=None, tone=True):
        x, y, w, h = slot
        im = (crop_uv(img, s) if s else img).resize((w, h), Image.LANCZOS)
        a = np.asarray(im, float) / 255
        rgb = srgb2lin(a[..., :3]); al = a[..., 3]
        if tone:
            lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
            mean = (lum * al).sum() / max(1e-6, al.sum())
            d = np.clip(lum / max(mean, 1e-6), 0, 3.5)
            rgb = np.repeat(d[..., None], 3, -1)
        msk = al > 0.02
        rgb = dilate(rgb, msk, 6)
        return x, y, w, h, rgb, al

    blocks = []
    # eyes: sclera kept, iris normalised grey (tinted per character); iris mask -> normal alpha
    x, y, w, h = SLOT['eye']
    e = np.asarray(eye.resize((w, h), Image.LANCZOS), float) / 255
    er = srgb2lin(e[..., :3])
    r_, g_, b_ = e[..., 0], e[..., 1], e[..., 2]
    sat = e[..., :3].max(-1) - e[..., :3].min(-1)
    iris = ((sat > 0.18) | (e[..., :3].max(-1) < 0.22)).astype(float)
    iris = blur(iris, 1)
    iris = np.clip((iris - 0.3) / 0.4, 0, 1)
    lum = er @ np.array([0.2126, 0.7152, 0.0722])
    im = (lum * iris).sum() / max(1, iris.sum())
    grey = np.repeat(np.clip(lum / max(im, 1e-6) * 0.55, 0, 3.5)[..., None], 3, -1)
    eye_rgb = er * (1 - iris[..., None]) + grey * iris[..., None]
    blocks.append(('eye', x, y, w, h, eye_rgb, 0.5 + 0.5 * iris, None))
    x, y, w, h = SLOT['teeth']
    blocks.append(('teeth', x, y, w, h, srgb2lin(np.asarray(teeth.resize((w, h), Image.LANCZOS), float)[..., :3] / 255), np.ones((h, w)), None))
    x, y, w, h, rgb, al = card(lash, SLOT['lash'], src['lash'])
    blocks.append(('lash', x, y, w, h, rgb, al, None))
    for k, b in BROWS.items():
        img = Image.open(os.path.join(X, 'eyebrows/%s/%s.png' % (b, b))).convert('RGBA')
        x, y, w, h, rgb, al = card(img, SLOT['brow_' + k], src['brow_' + k])
        blocks.append(('brow', x, y, w, h, rgb, al, None))
    # beard cards: clumps of real tapered strands (the loose strand cards of MakeHuman's bob02 hair texture), roots on top
    strands = strand_cards(Image.open(os.path.join(X, 'hair/bob02/bob02_diffuse.png')).convert('RGBA'))
    log('beard strands', len(strands))
    x, y, w, h = SLOT['beard']
    rgb, al = strand_sheet(strands, w, h, np.random.default_rng(5), 30, (0.55, 1.0))
    blocks.append(('beard', x, y, w, h, rgb, al, None))
    x, y, w, h = SLOT['beard2']
    rgb, al = strand_sheet(strands, w, h, np.random.default_rng(9), 26, (0.7, 1.0))
    blocks.append(('beard', x, y, w, h, rgb, al, None))

    for v, sk in SKINS.items():
        d = os.path.join(X, 'skins', sk)
        fn = [f for f in os.listdir(d) if f.endswith('.png')][0]
        img = Image.open(os.path.join(d, fn)).convert('RGB')
        alb = np.zeros((A, A, 3)); alp = np.zeros((A, A)); nor = np.zeros((A, A, 3)); nor[..., 2] = 1; nor = nor * 0.5 + 0.5; nor[..., 2] = 1
        nalpha = np.zeros((A, A))
        # skin islands: mean colour over the face island
        # the photo is a detail layer: large-scale colour casts and baked light are flattened (the look's skin colour and
        # the real lights do that work), pores, redness, creases and stubble stay; normalised on the face front
        mean = None
        for key, slot in (('head', SLOT['head']), ('mouth', SLOT['mouth']), ('pocket', SLOT['pocket']), ('hand', SLOT['hand']), ('neck', SLOT['neck'])):
            s = src[key] if key != 'hand' else (*src_isl['hand'][0]['uv0'], *src_isl['hand'][0]['uv1'])
            c = crop_uv(img, s)
            x, y, w, h = slot
            msk = island_mask(src_isl[key], V, VT, F, c.size, s)
            cl = srgb2lin(np.asarray(c, float) / 255)
            cl = fill(cl, msk)
            cl = np.stack([np.asarray(Image.fromarray(cl[..., k].astype(np.float32), 'F').resize((w, h), Image.LANCZOS)) for k in range(3)], -1).astype(float)
            cl = np.clip(cl, 1e-4, None)
            Lw = np.array([0.2126, 0.7152, 0.0722])
            L = cl @ Lw
            sig = max(w, h) * 0.045
            Lb = blur(L, sig)
            C = cl / L[..., None]
            Cb = np.stack([blur(C[..., k], sig) for k in range(3)], -1)
            cl = cl * (np.maximum(Lb, 1e-4) ** -0.45)[..., None] * np.maximum(Cb, 1e-3) ** -0.8
            if mean is None:
                win = np.zeros((h, w)); win[int(h * 0.33):int(h * 0.68), int(w * 0.38):int(w * 0.89)] = 1
                mk = np.asarray(Image.fromarray((msk * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR), float) / 255 > 0.5
                ref = win * mk
                mean = (cl * ref[..., None]).reshape(-1, 3).sum(0) / ref.sum()
            det = cl / mean[None, None]
            alb[y:y + h, x:x + w] = np.clip(det * 0.25, 0, 1)
            alp[y:y + h, x:x + w] = 1
            lum = det @ np.array([0.2126, 0.7152, 0.0722])
            pn = normal_from(lum, 4.0 if key != 'mouth' else 1.5) * 2 - 1
            gn = geoN[y:y + h, x:x + w]
            bn = np.stack([gn[..., 0] + pn[..., 0], gn[..., 1] + pn[..., 1], gn[..., 2] * pn[..., 2]], -1)
            bn /= np.linalg.norm(bn, axis=-1, keepdims=True) + 1e-12
            nor[y:y + h, x:x + w] = bn * 0.5 + 0.5
        for name, x, y, w, h, rgb, al, iris in blocks:
            alb[y:y + h, x:x + w] = np.clip(rgb * 0.25, 0, 1)
            alp[y:y + h, x:x + w] = al
            if iris is not None:
                nalpha[y:y + h, x:x + w] = iris
        out = np.concatenate([lin2srgb(alb), alp[..., None]], -1)
        Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'face_%s.webp' % v), quality=90, method=6, exact=True)
        Image.fromarray((np.clip(nor, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB').save(os.path.join(OUT, 'face_%s_n.webp' % v), quality=94, method=6)
        log('atlas', v)


def bake_hair(hairs):
    for hs in hairs:
        d = os.path.join(X, 'hair', hs)
        fn = [f for f in os.listdir(d) if f.endswith('_diffuse.png')][0]
        img = Image.open(os.path.join(d, fn)).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
        a = np.asarray(img, float) / 255
        rgb = srgb2lin(a[..., :3]); al = a[..., 3]
        lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
        mean = (lum * al).sum() / max(1e-6, al.sum())
        det = np.clip((lum / mean) ** 0.7, 0, 2.2)  # softened: baked highlights read as plastic under real lights
        det = dilate(np.repeat(det[..., None], 3, -1), al > 0.05, 8)[..., 0]
        out = np.stack([lin2srgb(det * 0.25)] * 3 + [al], -1)
        Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, 'hair_%s.webp' % hs), quality=90, method=6, exact=True)


# ------------------------------------------------------------------ preview (flat-shaded painter's render)
def render(P, T, W, H, view, scale, center, col=(200, 170, 150)):
    img = Image.new('RGB', (W, H), (40, 44, 52))
    d = ImageDraw.Draw(img)
    if view == 'side':
        Q_ = np.stack([P[:, 2], P[:, 1], -P[:, 0]], 1)
    elif view == 'q':
        a = math.radians(35)
        Q_ = np.stack([P[:, 0] * math.cos(a) + P[:, 2] * math.sin(a), P[:, 1], -P[:, 0] * math.sin(a) + P[:, 2] * math.cos(a)], 1)
    else:
        Q_ = P.copy()
    a, b, c = Q_[T[:, 0]], Q_[T[:, 1]], Q_[T[:, 2]]
    n = np.cross(b - a, c - a)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    z = (a[:, 2] + b[:, 2] + c[:, 2]) / 3
    L = np.array([-0.4, 0.5, 0.75]); L /= np.linalg.norm(L)
    for i in np.argsort(z):
        sh = abs(n[i] @ L) * 0.85 + 0.15
        pts = [((q[0] - center[0]) * scale + W / 2, H / 2 - (q[1] - center[1]) * scale) for q in (a[i], b[i], c[i])]
        d.polygon(pts, fill=tuple(int(v * sh) for v in col), outline=tuple(int(v * sh * 0.8) for v in col))
    return img


def preview(parts, hairs, prev, land):
    hp = parts['head']
    c = (0, (land['crown'] + land['chin']) / 2 - 0.2)
    ims = []
    for view in ('front', 'q', 'side'):
        allP, allT, off = [], [], 0
        for k in ('head', 'eyes', 'brow_mid', 'lashes', 'beard_full'):
            p = parts[k]
            allP.append(p.pos); allT.append(p.tris + off); off += len(p.pos)
        ims.append(render(np.concatenate(allP), np.concatenate(allT), 420, 520, view, 160, c if view != 'side' else (0.6, c[1])))
    W = Image.new('RGB', (420 * len(ims), 520))
    for i, im in enumerate(ims):
        W.paste(im, (i * 420, 0))
    W.save(os.path.join(prev, 'head.png'))
    h = parts['hand']
    ims = [render(h.pos, h.tris, 300, 360, v, 140, (0, -0.5)) for v in ('front', 'side', 'q')]
    W = Image.new('RGB', (900, 360))
    for i, im in enumerate(ims):
        W.paste(im, (i * 300, 0))
    W.save(os.path.join(prev, 'hand.png'))
    ims = []
    for k, p in hairs.items():
        allP = np.concatenate([hp.pos, p.pos]); allT = np.concatenate([hp.tris, p.tris + len(hp.pos)])
        ims.append(render(allP, allT, 240, 300, 'q', 90, (0, c[1] - 0.3), (150, 120, 90)))
    W = Image.new('RGB', (240 * 5, 600))
    for i, im in enumerate(ims):
        W.paste(im, ((i % 5) * 240, (i // 5) * 300))
    W.save(os.path.join(prev, 'hair.png'))


if __name__ == '__main__':
    main()
