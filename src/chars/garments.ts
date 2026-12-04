// SALTCROWN wardrobe for the Limbo Phobia body: period sea-going clothes painted with Limbo's own garment kit
// (src/chars/limbo/humanClothes.ts garmentKit: weave noise, baked fold light, hems, seams, pockets) onto the
// character's 256 px page, plus their modelled details (belts, buckles, plackets, cuffs) as garment shells.
//   sc_shirt      loose linen shirt, laced neck opening
//   sc_waistcoat  buttoned waistcoat over linen sleeves (and a cravat)
//   sc_frock      captain's frock coat: wide cuffs, lapels, braid, brass buttons, tails to the knee
//   sc_navycoat   Admiralty coat: white facings, gold buttons, piping, white cross-belt
//   sc_apron      cook's apron, bib and front panel only (the back is cut out of the skirt)
//   sc_robe       long robe with a sash and an embroidered hem
//   sc_gambeson   quilted padded jacket (under armour)
//   sc_cuirass    leather-and-iron breastplate with lames over the hips
//   sc_harness    leather straps and a big buckle over bare skin
//   sc_rags       a torn, patched shirt
//   sc_plates     cogborn brass plating (torso, limbs, hands, feet)
//   sc_trousers   canvas sailor trousers (sc_trousers_short: rolled to the knee)
//   sc_breeches   knee breeches with stockings
//   sc_boots_tall soft leather riding boots, folded cuff
//   sc_shoes_buckle  low shoes with a square buckle
// Extra colours ride in LookPart.item as 'sc:' + JSON ({ trim, face, shirt, btn, belt }).
import { defGarment, defGarmentShell, garmentKit as K, type Paint } from './limbo/humanClothes';
import type { Surf } from './limbo/humanPaint';
import { makeRamp, mixHex, scaleHex, ph } from './limbo/pixel';
import type { LookPart } from './limbo/humanRig';

export interface Trims { trim?: number; face?: number; shirt?: number; btn?: number; belt?: number; sash?: number; worn?: number }
export const trimItem = (t: Trims) => 'sc:' + JSON.stringify(t);
const cache = new Map<string, Trims>();
function trims(P: Paint): Trims {
  const it = P.lp.item || '';
  let t = cache.get(it);
  if (!t) { t = it.startsWith('sc:') ? (JSON.parse(it.slice(3)) as Trims) : {}; cache.set(it, t); }
  return t;
}
const ramp = (c: number) => makeRamp(scaleHex(c, 0.86), 8, { hueShift: 0.035, spread: 0.58 });
const GOLD = 0xc9a24a, BRASS = 0xb08a3a, LINEN = 0xe6dcc4, LEATHER = 0x5a3a24, IRON = 0x6a6c70;
const X = (S: Surf, d: number) => Math.round(S.X(d) - 0.5);
const Y = (S: Surf, y: number) => Math.round(S.Y(y));

/** paint columns deg0..deg1 (wrapping) between heights y0 (top) and y1 with a ramp and a weave */
function panel(S: Surf, d0: number, d1: number, y0: number, y1: number, R: number[], k: Parameters<typeof K.weave>[1], base = 3.8) {
  const a = Math.round(S.Y(y0)), b = Math.round(S.Y(y1));
  for (let y = Math.max(0, a); y < Math.min(S.h, b); y++) for (let x = 0; x < S.w; x++) {
    const d = S.deg(x);
    if (d < d0 || d > d1) continue;
    S.put(x, y, R, base + K.weave(S, k, x, y) + S.light(x, y) * 0.7);
  }
}
/** a metal button: highlight, body, shadow below */
function stud(S: Surf, x: number, y: number, c: number) {
  S.pc.set(x, y, mixHex(c, 0xffffff, 0.45)); S.pc.set(x + 1, y, c); S.pc.set(x, y + 1, scaleHex(c, 0.7)); S.pc.set(x + 1, y + 1, scaleHex(c, 0.55));
  S.pc.blend(x, y + 2, 0x101010, 0.35); S.pc.blend(x + 1, y + 2, 0x101010, 0.25);
}
/** braid: a woven metallic cord down a column (alternate lit / dark pixels) */
function braidV(S: Surf, deg: number, y0: number, y1: number, c: number, w = 1) {
  const x = X(S, deg);
  for (let y = Y(S, y0); y <= Y(S, y1); y++) for (let i = 0; i < w; i++) S.pc.set(x + i, y, (y + i) % 2 ? mixHex(c, 0xffffff, 0.3) : scaleHex(c, 0.72));
}
function braidH(S: Surf, y: number, c: number, d0 = -180, d1 = 180, rows = 1) {
  const r = Y(S, y);
  for (let x = 0; x < S.w; x++) { const d = S.deg(x); if (d < d0 || d > d1) continue; for (let j = 0; j < rows; j++) S.pc.set(x, r + j, (x + j) % 2 ? mixHex(c, 0xffffff, 0.3) : scaleHex(c, 0.72)); }
}
/** a strap across the torso between two (deg, y) points, w pixels wide, with stitched edges */
function strap(S: Surf, a: [number, number], b: [number, number], w: number, c: number) {
  const R = ramp(c);
  const x0 = S.X(a[0]), y0 = S.Y(a[1]), x1 = S.X(b[0]), y1 = S.Y(b[1]);
  const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5);
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    for (let j = 0; j < w; j++) {
      const xx = Math.round(x), yy = Math.round(y + j - w / 2);
      const edge = j === 0 || j === w - 1;
      S.pc.set(xx, yy, edge ? R[2] : R[4 + ((xx + yy) % 3 === 0 ? 1 : 0)]);
      if (j === 1 && i % 3 === 0) S.pc.set(xx, yy, R[6]);
    }
  }
}
/** a leather belt round the waist with a buckle at the front */
function belt(S: Surf, y: number, c = LEATHER, buckle = BRASS, rows = 3) {
  const R = ramp(c), r0 = Y(S, y);
  for (let x = 0; x < S.w; x++) for (let j = 0; j < rows; j++) S.pc.set(x, r0 + j, j === 0 ? R[5] : j === rows - 1 ? R[2] : R[ph(x, j, 5) < 0.2 ? 3 : 4]);
  const bx = X(S, 0) - 2;
  for (let i = 0; i < 5; i++) for (let j = -1; j <= rows; j++) {
    const edge = i === 0 || i === 4 || j === -1 || j === rows;
    if (edge) S.pc.set(bx + i, r0 + j, j === -1 || i === 0 ? mixHex(buckle, 0xffffff, 0.4) : scaleHex(buckle, 0.65));
  }
  S.pc.set(bx + 2, r0 + 1, scaleHex(buckle, 0.8));
}
/** sash: a wide cloth band round the waist, knotted on the left hip with hanging ends */
function sash(S: Surf, y: number, c: number) {
  const R = ramp(c), r0 = Y(S, y);
  for (let x = 0; x < S.w; x++) for (let j = 0; j < 5; j++) S.put(x, r0 + j, R, 3.6 + (j === 0 ? 1.4 : j === 4 ? -1.2 : 0) + Math.sin(x * 0.9 + j) * 0.45);
  const kx = X(S, 62);
  for (let j = 0; j < 4; j++) for (let i = -1; i <= 1; i++) S.pc.set(kx + i, r0 + j, R[i === 0 ? 6 : 3]);
}

// ------------------------------------------------------------------ shirts
function linenSleeve(S: Surf, P: Paint, c: number, sleeve: string) {
  const Pl: Paint = { ...P, color: c, R: ramp(c), F: makeRamp(scaleHex(c, 0.86), 15, { hueShift: 0.035, spread: 0.58 }) };
  K.sleeveBase(S, Pl, 'cotton', sleeve, 'hem');
  // billowing: long soft folds and a gathered cuff
  K.wrinkles(S, Pl, [-150, 150], -0.05, -0.42, 7, P.seed + 31);
  if (sleeve === 'long') for (let x = 0; x < S.w; x += 3) S.pc.blend(x, Y(S, -0.49), Pl.R[2], 0.5);
  if (sleeve === 'short') for (let x = 0; x < S.w; x++) { S.pc.set(x, Y(S, -0.17), Pl.R[5]); S.pc.set(x, Y(S, -0.16), Pl.R[3]); } // the rolled cuff
}
function laceNeck(S: Surf, P: Paint) {
  // the slit at the throat, criss-cross lacing, the skin showing through
  for (let y = Y(S, 1.47); y < Y(S, 1.36); y++) {
    const t = (y - Y(S, 1.47)) / Math.max(1, Y(S, 1.36) - Y(S, 1.47));
    const w = Math.round(2.5 * (1 - t)) + 1;
    for (let i = -w; i <= w; i++) S.pc.blend(X(S, 0) + i, y, 0x3a2418, i === -w || i === w ? 0.55 : 0.0);
    if (y % 3 === 0) { S.pc.set(X(S, 0) - w, y, 0x6a4a2a); S.pc.set(X(S, 0) + w, y + 1, 0x6a4a2a); S.pc.set(X(S, 0), y, 0x8a6a42); }
  }
}
defGarment('sc_shirt', {
  torso: (S, P) => {
    K.topBase(S, P, 'cotton', 'v');
    laceNeck(S, P);
    K.wrinkles(S, P, [-60, 60], 1.0, 1.3, 8, P.seed + 3);
    K.wrinkles(S, P, [120, 240], 1.0, 1.3, 5, P.seed + 4);
  },
  arm: (S, P) => linenSleeve(S, P, P.color, P.lp.sleeve || 'long'),
  collar: (S, P) => K.collarPaint(S, P, 'cotton'),
}, { top: { sleeve: 'long', thick: 0.006, hem: 0.93, collar: 'shirt', tuck: true } });

defGarment('sc_rags', {
  torso: (S, P) => {
    const m = K.topBase(S, P, 'canvas', 'scoop', 0.9);
    // patches (another cloth, coarse stitches round them) and holes
    const pc = [0x8a7a5a, 0x6a5a4a, 0x7a4a3a];
    for (let i = 0; i < 3; i++) {
      const d = (ph(i, P.seed, 2) - 0.5) * 300, y = 0.98 + ph(i, P.seed, 3) * 0.36, w = 5 + Math.floor(ph(i, P.seed, 4) * 4), h = 4 + Math.floor(ph(i, P.seed, 5) * 4);
      const R = ramp(pc[i % 3]);
      const x0 = X(S, d), y0 = Y(S, y);
      for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) {
        const edge = j === 0 || k === 0 || j === h - 1 || k === w - 1;
        S.pc.set(x0 + k, y0 + j, edge ? ((j + k) % 2 ? 0x2a2018 : R[3]) : R[4 + ((j + k) % 3 === 0 ? 1 : 0)]);
      }
    }
    // ragged hem
    for (let x = 0; x < S.w; x++) { const tear = Math.floor(ph(x, 7, P.seed) * 4); for (let j = 0; j < tear; j++) S.pc.set(x, Y(S, 0.9) - j, P.R[1]); }
    void m;
  },
  arm: (S, P) => {
    K.sleeveBase(S, P, 'canvas', 'short', 'hem');
    for (let x = 0; x < S.w; x++) { const t = Math.floor(ph(x, 3, P.seed) * 4); for (let j = 0; j < t; j++) S.pc.set(x, Y(S, -0.15) - j, P.R[1]); }
  },
  collar: (S, P) => K.collarPaint(S, P, 'canvas'),
}, { top: { sleeve: 'short', thick: 0.006, hem: 0.9, collar: '' } });

// ------------------------------------------------------------------ waistcoat (shirt sleeves under it)
defGarment('sc_waistcoat', {
  torso: (S, P) => {
    const t = trims(P);
    const shirt = t.shirt ?? LINEN;
    // the shirt front and a cravat in the V
    const RS = ramp(shirt);
    for (let y = Y(S, 1.5); y < Y(S, 1.18); y++) for (let x = 0; x < S.w; x++) if (Math.abs(S.deg(x)) < 26) S.put(x, y, RS, 4.2 + K.weave(S, 'cotton', x, y) + S.light(x, y) * 0.6);
    for (let y = Y(S, 1.47); y < Y(S, 1.3); y++) for (let i = -3; i <= 3; i++) S.pc.set(X(S, 0) + i, y, RS[(i + y) % 3 === 0 ? 4 : 6]); // the ruffled cravat
    // the waistcoat: a deep V, buttons, welt pockets, a plain back panel (lining colour)
    const m = (x: number, y: number) => { const yy = S.yAt(y), d = Math.abs(S.deg(x)); const v = 1.47 - Math.max(0, 1 - d / 28) * 0.3; return yy <= v && yy >= P.sh.topHem && !(d > 62 && d < 118 && yy > 1.36); };
    K.cloth(S, P, 'wool', 1.5, P.sh.topHem, m);
    const back = t.face ?? scaleHex(P.color, 0.7), RB = ramp(back);
    for (let y = Y(S, 1.47); y < Y(S, P.sh.topHem); y++) for (let x = 0; x < S.w; x++) if (Math.abs(S.deg(x)) > 125 && m(x, y)) S.put(x, y, RB, 4.4 + (x % 2 ? 0.2 : -0.2) + S.light(x, y) * 0.5);
    // front edges, buttons, pockets, the points at the hem
    for (const k of [-1, 1]) K.vline(S, k * 3, 1.18, P.sh.topHem, P.R[2], 0.7);
    const bc = t.btn ?? BRASS;
    for (let yy = 1.17; yy > P.sh.topHem + 0.03; yy -= 0.045) stud(S, X(S, -6), Y(S, yy), bc);
    for (const k of [-1, 1]) { for (let i = 0; i < 6; i++) S.pc.set(X(S, k * 40) - 3 + i, Y(S, 1.02), P.R[1]); }
    for (let x = 0; x < S.w; x++) { const d = Math.abs(S.deg(x)); if (d < 30) for (let j = 0; j < Math.round((30 - d) / 9); j++) S.put(x, Y(S, P.sh.topHem) + j, P.R, 3.4); }
    K.hem(S, P, P.sh.topHem + 0.006);
    if (t.sash) sash(S, 0.99, t.sash); else if (t.belt) belt(S, 0.985, t.belt);
  },
  arm: (S, P) => { const t = trims(P); linenSleeve(S, P, t.shirt ?? LINEN, P.lp.sleeve || 'long'); },
  collar: (S, P) => { const t = trims(P); const Pl: Paint = { ...P, R: ramp(t.shirt ?? LINEN) }; K.collarPaint(S, Pl, 'cotton'); },
}, { top: { sleeve: 'long', thick: 0.008, hem: 0.9, collar: 'shirt' } });
defGarmentShell('sc_waistcoat', (lp) => {
  const t: Trims = (lp.item || '').startsWith('sc:') ? JSON.parse(lp.item!.slice(3)) : {};
  return t.sash ? [{ part: 'torso', kind: 'band', deg: 0, y: 0.995, w: 0, h: 5, t: 0.009 }] : t.belt ? [{ part: 'torso', kind: 'band', deg: 0, y: 0.99, w: 0, h: 3, t: 0.007 }, { part: 'torso', kind: 'box', deg: 0, y: 0.992, w: 5, h: 5, t: 0.011 }] : [];
});

// ------------------------------------------------------------------ coats
interface CoatOpt { face: number; trim: number; btn: number; navy?: boolean }
function coatTorso(S: Surf, P: Paint, o: CoatOpt) {
  K.topBase(S, P, 'wool', 'open');
  const RF = ramp(o.face);
  // lapels: wide facings turned back from the collar, narrowing toward the waist
  for (let y = Y(S, 1.49); y < Y(S, o.navy ? 1.02 : 1.22); y++) {
    const yy = S.yAt(y), f = Math.max(0, Math.min(1, (yy - (o.navy ? 1.02 : 1.22)) / (o.navy ? 0.47 : 0.27)));
    const w = o.navy ? 10 + 6 * f : 6 + 16 * f;
    for (const k of [-1, 1]) for (let x = 0; x < S.w; x++) {
      const d = S.deg(x) * k;
      if (d < 12 || d > 12 + w) continue;
      S.put(x, y, RF, 4.1 + K.weave(S, 'wool', x, y) * 0.6 + (d > 12 + w - 2 ? -1 : 0) + S.light(x, y) * 0.5);
    }
  }
  // front edges in braid; buttons along both edges; a waist seam; pocket flaps on the back skirt join
  for (const k of [-1, 1]) braidV(S, k * 12, 1.49, P.sh.outerHem, o.trim);
  const step = o.navy ? 0.07 : 0.06;
  for (let yy = o.navy ? 1.42 : 1.2; yy > P.sh.outerHem + 0.02; yy -= step) for (const k of [-1, 1]) stud(S, X(S, k * (o.navy ? 22 : 17)) - (k < 0 ? 1 : 0), Y(S, yy), o.btn);
  for (let x = 0; x < S.w; x++) if (Math.abs(S.deg(x)) > 14) S.pc.blend(x, Y(S, 0.985), P.R[2], 0.55);
  // back: centre seam, two buttons at the waist where the pleats start
  K.vline(S, 180, 1.42, P.sh.outerHem, P.R[2], 0.7);
  for (const k of [-1, 1]) stud(S, X(S, 180 + k * 14), Y(S, 0.99), o.btn);
  K.wrinkles(S, P, [30, 80], 1.0, 1.25, 4, P.seed + 11); K.wrinkles(S, P, [-80, -30], 1.0, 1.25, 4, P.seed + 12);
  if (o.navy) {
    // the white cross-belt from the right shoulder to the left hip, a brass plate where it crosses the chest
    strap(S, [-40, 1.46], [70, 0.96], 3, 0xe8e4d8);
    const px = X(S, 2), py = Y(S, 1.2);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) S.pc.set(px + i, py + j, j === 0 ? mixHex(GOLD, 0xffffff, 0.4) : j === 2 ? scaleHex(GOLD, 0.6) : GOLD);
  }
  K.wear(S, P, 1.45, P.sh.outerHem);
}
function coatArm(S: Surf, P: Paint, o: CoatOpt) {
  K.sleeveBase(S, P, 'wool', 'long', 'hem');
  // the big turned-back cuff (facing colour), braid along its top, buttons on the outside
  const RF = ramp(o.face), top = o.navy ? -0.44 : -0.4;
  for (let y = Y(S, top); y < Y(S, -0.515); y++) for (let x = 0; x < S.w; x++) S.put(x, y, RF, 4 + K.weave(S, 'wool', x, y) * 0.6 + (y === Y(S, top) ? 1.2 : 0) + S.light(x, y) * 0.5);
  braidH(S, top, o.trim);
  for (let i = 0; i < 3; i++) stud(S, X(S, 90) - 1, Y(S, top - 0.02 - i * 0.03), o.btn);
  K.wrinkles(S, P, [-80, 40], -0.26, -0.33, 4, P.seed + 7);
}
function coatSkirt(S: Surf, P: Paint, o: CoatOpt) {
  K.cloth(S, P, 'wool', 1.02, 0.5);
  // braid round the open front edges and the hem; flapped pockets with three buttons; the back vent
  const hemY = P.sh.tails;
  for (const k of [-1, 1]) braidV(S, k * 26, 1.02, hemY);
  braidH(S, hemY + 0.012, o.trim);
  for (const k of [-1, 1]) {
    const x0 = X(S, k * 62) - 4, y0 = Y(S, 0.9);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) S.pc.set(x0 + i, y0 + j, j === 3 || i === 0 || i === 8 ? P.R[2] : P.R[j === 0 ? 6 : 4]);
    for (let i = 0; i < 3; i++) stud(S, x0 + 1 + i * 3, y0 + 4, o.btn);
  }
  K.vline(S, 180, 1.0, hemY, P.R[1], 0.9);
  for (let yy = 0.96; yy > hemY + 0.06; yy -= 0.08) stud(S, X(S, 176), Y(S, yy), o.btn);
  // heavy folds hanging from the pleats
  for (let x = 0; x < S.w; x += 5) for (let y = Y(S, 0.92); y < Y(S, hemY); y++) { S.pc.blend(x, y, P.R[2], 0.35); S.pc.blend(x + 1, y, P.R[6], 0.2); }
}
const coatOpt = (P: Paint, navy = false): CoatOpt => {
  const t = trims(P);
  return { face: t.face ?? (navy ? 0xe8e4d8 : scaleHex(P.color, 0.6)), trim: t.trim ?? GOLD, btn: t.btn ?? (navy ? GOLD : BRASS), navy };
};
defGarment('sc_frock', {
  torso: (S, P) => coatTorso(S, P, coatOpt(P)),
  arm: (S, P) => coatArm(S, P, coatOpt(P)),
  skirt: (S, P) => coatSkirt(S, P, coatOpt(P)),
  collar: (S, P) => { const o = coatOpt(P); K.collarPaint(S, { ...P, R: ramp(o.face) }, 'wool'); braidH(S, 0.98, o.trim); },
}, { top: { sleeve: 'long', thick: 0.018, hem: 0.9, collar: 'coat', tails: 0.5, open: true } });
defGarment('sc_frock_long', {
  torso: (S, P) => coatTorso(S, P, coatOpt(P)),
  arm: (S, P) => coatArm(S, P, coatOpt(P)),
  skirt: (S, P) => coatSkirt(S, P, coatOpt(P)),
  collar: (S, P) => { const o = coatOpt(P); K.collarPaint(S, { ...P, R: ramp(o.face) }, 'wool'); braidH(S, 0.98, o.trim); },
}, { top: { sleeve: 'long', thick: 0.02, hem: 0.9, collar: 'coat', tails: 0.36, open: true } });
defGarment('sc_navycoat', {
  torso: (S, P) => coatTorso(S, P, coatOpt(P, true)),
  arm: (S, P) => coatArm(S, P, coatOpt(P, true)),
  skirt: (S, P) => coatSkirt(S, P, coatOpt(P, true)),
  collar: (S, P) => { const o = coatOpt(P, true); K.collarPaint(S, { ...P, R: ramp(o.face) }, 'wool'); },
}, { top: { sleeve: 'long', thick: 0.016, hem: 0.92, collar: 'coat', tails: 0.58, open: true } });
for (const t of ['sc_frock', 'sc_frock_long', 'sc_navycoat']) defGarmentShell(t, () => [
  { part: 'arm', kind: 'band', deg: 0, y: t === 'sc_navycoat' ? -0.44 : -0.4, w: 0, h: 3, t: 0.009, layer: 'outer' },
]);

// ------------------------------------------------------------------ apron (front only: the skirt's back is cut away)
defGarment('sc_apron', {
  torso: (S, P) => {
    // the bib on the chest, the neck strap, the ties round the waist; the shirt underneath shows everywhere else
    const bib = (x: number, y: number) => { const yy = S.yAt(y), d = Math.abs(S.deg(x)); return yy <= 1.36 && yy >= P.sh.outerHem && d < 34 - Math.max(0, yy - 1.2) * 40; };
    K.cloth(S, P, 'canvas', 1.36, P.sh.outerHem, bib);
    for (let x = 0; x < S.w; x++) { const d = Math.abs(S.deg(x)); if (d < 33) { S.pc.set(x, Y(S, 1.36), P.R[2]); } }
    for (const k of [-1, 1]) strap(S, [k * 22, 1.36], [k * 28, 1.5], 2, P.color);
    for (let x = 0; x < S.w; x++) { S.pc.set(x, Y(S, 0.99), P.R[3]); S.pc.set(x, Y(S, 0.99) + 1, P.R[5]); }
    // a pocket and kitchen stains
    K.pocket(S, P, 0, 1.16, 8, 6);
    for (let i = 0; i < 9; i++) S.pc.blend(X(S, (ph(i, P.seed, 9) - 0.5) * 50), Y(S, 1.0 + ph(i, P.seed, 8) * 0.3), mixHex(0x8a5a2a, 0xa83a2a, ph(i, 2, 3)), 0.35);
  },
  skirt: (S, P) => {
    S.cut = true;
    for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) {
      const d = Math.abs(S.deg(x)), yy = S.yAt(y);
      if (d > 78 || yy < P.sh.tails) { S.pc.set(x, y, P.R[3], 0); continue; }
      S.put(x, y, P.R, 4.2 + K.weave(S, 'canvas', x, y) + (d > 72 ? -1 : 0));
    }
    for (let x = 0; x < S.w; x++) if (Math.abs(S.deg(x)) <= 78) S.pc.set(x, Y(S, P.sh.tails + 0.012), P.R[2]);
    for (let i = 0; i < 12; i++) S.pc.blend(X(S, (ph(i, P.seed, 5) - 0.5) * 130), Y(S, 0.62 + ph(i, P.seed, 6) * 0.3), mixHex(0x7a4a24, 0x9a3a2a, ph(i, 4, 1)), 0.4);
    for (let x = 0; x < S.w; x += 6) for (let y = Y(S, 0.95); y < Y(S, P.sh.tails); y++) if (Math.abs(S.deg(x)) < 74) S.pc.blend(x, y, P.R[2], 0.3);
  },
}, { top: { sleeve: 'none', thick: 0.004, hem: 0.93, collar: '', tails: 0.46 } });

// ------------------------------------------------------------------ robe
defGarment('sc_robe', {
  torso: (S, P) => {
    const t = trims(P);
    K.topBase(S, P, 'wool', 'v');
    // a wrapped front: the overlap edge runs from the right shoulder to the left hip, trimmed
    for (let y = Y(S, 1.47); y < Y(S, 0.9); y++) { const f = (y - Y(S, 1.47)) / (Y(S, 0.9) - Y(S, 1.47)); const x = X(S, -8 + f * 34); S.pc.set(x, y, P.R[1]); S.pc.set(x + 1, y, scaleHex(t.trim ?? GOLD, 0.9)); S.pc.blend(x + 2, y, P.R[6], 0.5); }
    sash(S, 1.0, t.sash ?? t.trim ?? GOLD);
    for (let x = 0; x < S.w; x += 4) for (let y = Y(S, 1.36); y < Y(S, 1.02); y++) S.pc.blend(x, y, P.R[2], 0.22);
  },
  arm: (S, P) => {
    const t = trims(P);
    K.sleeveBase(S, P, 'wool', 'long', 'hem');
    braidH(S, -0.48, t.trim ?? GOLD, -180, 180, 2);
    for (let x = 0; x < S.w; x += 3) for (let y = Y(S, -0.2); y < Y(S, -0.5); y++) S.pc.blend(x, y, P.R[2], 0.25); // wide sleeves hang in folds
  },
  skirt: (S, P) => {
    const t = trims(P);
    K.cloth(S, P, 'wool', 1.02, 0.5);
    for (let x = 0; x < S.w; x += 4) for (let y = Y(S, 0.98); y < S.h; y++) { S.pc.blend(x, y, P.R[2], 0.45); S.pc.blend(x + 1, y, P.R[6], 0.25); }
    // an embroidered band above the hem: a running pattern of diamonds
    const tr = t.trim ?? GOLD, yb = Y(S, P.sh.tails + 0.05);
    for (let x = 0; x < S.w; x++) { S.pc.set(x, yb - 2, scaleHex(tr, 0.7)); S.pc.set(x, yb + 2, scaleHex(tr, 0.7)); const m = x % 4; S.pc.set(x, yb + (m === 0 ? 0 : m === 2 ? 0 : m === 1 ? -1 : 1), tr); }
    K.hem(S, P, P.sh.tails + 0.012);
  },
  collar: (S, P) => K.collarPaint(S, P, 'wool'),
}, { top: { sleeve: 'long', thick: 0.012, hem: 0.95, collar: '', tails: 0.12 } });
defGarmentShell('sc_robe', () => [{ part: 'torso', kind: 'band', deg: 0, y: 1.005, w: 0, h: 5, t: 0.008, layer: 'outer' }]);

// ------------------------------------------------------------------ armour
defGarment('sc_gambeson', {
  torso: (S, P) => {
    K.topBase(S, P, 'canvas', 'collar');
    // diamond quilting
    for (let y = Y(S, 1.47); y < Y(S, P.sh.topHem); y++) for (let x = 0; x < S.w; x++) if ((x + y) % 7 === 0 || (x - y + 70) % 7 === 0) S.pc.blend(x, y, P.R[2], 0.55);
    K.buttonFront(S, P, 1.45, P.sh.topHem, 0x3a2a1a, 0.05);
  },
  arm: (S, P) => {
    K.sleeveBase(S, P, 'canvas', 'long', 'hem');
    for (let y = Y(S, 0.0); y < Y(S, -0.5); y++) if (y % 5 === 0) for (let x = 0; x < S.w; x++) S.pc.blend(x, y, P.R[2], 0.5);
  },
  collar: (S, P) => K.collarPaint(S, P, 'canvas'),
}, { top: { sleeve: 'long', thick: 0.012, hem: 0.9, collar: 'shirt' } });
defGarment('sc_cuirass', {
  torso: (S, P) => {
    const t = trims(P);
    const plate = (x: number, y: number) => { const yy = S.yAt(y), d = Math.abs(S.deg(x)); return yy <= 1.44 - Math.max(0, 1 - d / 40) * 0.04 && yy >= P.sh.outerHem && !(d > 70 && d < 110 && yy > 1.32); };
    // boiled leather moulded over the chest, an iron ridge down the middle, riveted edges
    K.cloth(S, P, 'leather', 1.45, P.sh.outerHem, plate);
    for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) {
      if (!plate(x, y)) continue;
      const d = S.deg(x);
      if (Math.abs(d) < 3) S.pc.set(x, y, Math.abs(d) < 1.5 ? mixHex(IRON, 0xffffff, 0.25) : IRON);
      const edge = !plate(x, y - 2) || !plate(x, y + 2) || !plate(x - 2, y) || !plate(x + 2, y);
      if (edge) { S.pc.set(x, y, P.R[2]); if ((x + y) % 4 === 0) stud(S, x, y, t.btn ?? 0x9a9aa0); }
    }
    // the side straps and buckles
    for (const k of [-1, 1]) for (const yy of [1.3, 1.12]) { const x = X(S, k * 92); for (let i = -2; i <= 2; i++) S.pc.set(x + i, Y(S, yy), 0x3a2416); S.pc.set(x, Y(S, yy) - 1, BRASS); }
    belt(S, 0.98, t.belt ?? 0x3a2416, t.btn ?? BRASS);
  },
  arm: (S, P) => {
    // the pauldron: three lames over the shoulder
    for (let j = 0; j < 3; j++) {
      const y0 = Y(S, 0.07 - j * 0.045), y1 = Y(S, 0.03 - j * 0.045);
      for (let y = y0; y < y1; y++) for (let x = 0; x < S.w; x++) if (Math.abs(S.deg(x) - 70) < 95) S.put(x, y, P.R, 4 + K.weave(S, 'leather', x, y) + (y === y0 ? 1.4 : 0) + (y === y1 - 1 ? -1.2 : 0));
    }
    const t = trims(P);
    for (let i = 0; i < 4; i++) stud(S, X(S, 30 + i * 30), Y(S, 0.055), t.btn ?? 0x9a9aa0);
  },
  skirt: (S, P) => {
    // lames over the hips: overlapping bands, rivets, laced at the sides
    const t = trims(P);
    for (let y = 0; y < S.h; y++) {
      const yy = S.yAt(y);
      if (yy < P.sh.tails) continue;
      const band = Math.floor((1.02 - yy) / 0.05), f = ((1.02 - yy) / 0.05) % 1;
      for (let x = 0; x < S.w; x++) S.put(x, y, P.R, 3.8 + K.weave(S, 'leather', x, y) * 0.7 + (f < 0.18 ? 1.3 : f > 0.85 ? -1.3 : 0) + (band % 2 ? -0.3 : 0));
    }
    for (let k = 0; k < 4; k++) for (let x = 2; x < S.w; x += 6) stud(S, x, Y(S, 1.0 - k * 0.05), t.btn ?? 0x9a9aa0);
    for (const d of [90, -90]) K.vline(S, d, 1.02, P.sh.tails, 0x2a1a10, 0.9);
  },
}, { top: { sleeve: 'cap', thick: 0.016, hem: 0.9, collar: '', tails: 0.8 } });
defGarmentShell('sc_cuirass', () => [
  { part: 'torso', kind: 'band', deg: 0, y: 0.985, w: 0, h: 3, t: 0.008, layer: 'outer' },
  { part: 'torso', kind: 'box', deg: 0, y: 0.988, w: 5, h: 5, t: 0.013, layer: 'outer' },
  { part: 'arm', kind: 'band', deg: 0, y: 0.03, w: 0, h: 3, t: 0.008, layer: 'outer' },
]);

// ------------------------------------------------------------------ harness over bare skin
defGarment('sc_harness', {
  torso: (S, P) => {
    const t = trims(P);
    const c = P.color;
    // two straps over the shoulders crossing on the chest and the back, a ring where they meet, a wide belt
    strap(S, [-34, 1.47], [24, 1.04], 4, c); strap(S, [34, 1.47], [-24, 1.04], 4, c);
    strap(S, [-146, 1.47], [-204, 1.04], 4, c); strap(S, [146, 1.47], [204, 1.04], 4, c);
    const rx = X(S, 0), ry = Y(S, 1.25), mc = t.btn ?? IRON;
    for (let a = 0; a < 12; a++) { const x = Math.round(rx + Math.cos(a * 0.52) * 2.5), y = Math.round(ry + Math.sin(a * 0.52) * 2.5); S.pc.set(x, y, a < 4 ? mixHex(mc, 0xffffff, 0.4) : scaleHex(mc, 0.7)); }
    belt(S, 0.98, t.belt ?? c, t.btn ?? BRASS, 5);
  },
}, { top: { sleeve: 'none', thick: 0.003, hem: 0.96, collar: '' } });
defGarmentShell('sc_harness', () => [
  { part: 'torso', kind: 'band', deg: 0, y: 0.99, w: 0, h: 5, t: 0.01, layer: 'outer' },
  { part: 'torso', kind: 'box', deg: 0, y: 0.995, w: 7, h: 7, t: 0.016, layer: 'outer' },
  { part: 'torso', kind: 'box', deg: 0, y: 1.27, w: 5, h: 5, t: 0.01, layer: 'outer' },
]);

// ------------------------------------------------------------------ cogborn plating
function plates(S: Surf, P: Paint, top: number, bot: number, rows: number, cols: number, joints: number[] = []) {
  const t = trims(P);
  const seam = scaleHex(P.color, 0.35), riv = t.btn ?? mixHex(P.color, 0xffffff, 0.25);
  for (let y = Math.max(0, Y(S, top)); y < Math.min(S.h, Y(S, bot)); y++) {
    const yy = S.yAt(y);
    const joint = joints.some((j) => Math.abs(yy - j) < 0.025);
    for (let x = 0; x < S.w; x++) {
      if (joint) { S.put(x, y, ramp(0x2a2826), 3 + (x % 2 ? 0.8 : -0.4)); continue; } // the black flex joint
      const u = x / S.w * cols, v = (yy - bot) / (top - bot) * rows;
      const fu = u % 1, fv = v % 1;
      const edge = fu < 0.06 || fu > 0.94 || fv < 0.05 || fv > 0.95;
      const lit = fv > 0.8 ? 1.2 : fv < 0.2 ? -0.9 : 0;
      S.put(x, y, P.R, 3.9 + lit + (S.fbm(x, y, 4, 2, 21) - 0.5) * 1.2 + (ph(x, y, P.seed) < 0.04 ? -1.4 : 0) + S.light(x, y) * 0.5);
      if (edge) S.pc.set(x, y, seam);
      if ((fu > 0.1 && fu < 0.16 || fu > 0.84 && fu < 0.9) && (fv > 0.12 && fv < 0.2 || fv > 0.8 && fv < 0.88)) S.pc.set(x, y, riv);
    }
  }
  // patina and rust streaks under the rivets
  for (let i = 0; i < 14; i++) {
    const x = Math.floor(ph(i, P.seed, 41) * S.w), y0 = Math.floor(ph(i, P.seed, 42) * S.h);
    for (let j = 0; j < 4; j++) S.pc.blend(x, y0 + j, (t.worn ?? 0) > 0.5 ? 0x7a3a1a : 0x3a6a5a, 0.3 - j * 0.06);
  }
}
defGarment('sc_plates', {
  torso: (S, P) => {
    plates(S, P, 1.5, 0.8, 5, 10);
    // the boiler door on the chest, its gauge
    const cx = X(S, -16), cy = Y(S, 1.3);
    for (let a = 0; a < 20; a++) { const x = Math.round(cx + Math.cos(a * 0.314) * 4), y = Math.round(cy + Math.sin(a * 0.314) * 4); S.pc.set(x, y, a < 8 ? 0xe8d8a8 : 0x5a4a2a); }
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i * i + j * j < 6) S.pc.set(cx + i, cy + j, 0xf0ead8);
    S.pc.set(cx, cy, 0x2a1a10); S.pc.set(cx + 1, cy - 1, 0xc83a2a);
  },
  pelvis: (S, P) => plates(S, P, 1.0, 0.8, 2, 10),
  arm: (S, P) => plates(S, P, 0.07, -0.54, 6, 4, [-0.285]),
  leg: (S, P) => plates(S, P, 0.06, -0.87, 8, 4, [-0.43]),
  hand: (S, P) => plates(S, P, 1, 0, 3, 4),
  foot: (S, P) => plates(S, P, 1, 0, 3, 6),
}, { top: { sleeve: 'long', thick: 0.01, hem: 0.85, collar: '' }, leg: { kind: 'pants', thick: 0.012, flare: 0 } });

// ------------------------------------------------------------------ trousers, breeches
defGarment('sc_trousers', {
  pelvis: (S, P) => {
    K.cloth(S, P, 'canvas', P.sh.waist, 0.8);
    const r0 = Y(S, P.sh.waist);
    for (let x = 0; x < S.w; x++) { S.pc.set(x, r0, P.R[5]); S.pc.set(x, r0 + 1, P.R[3]); S.pc.set(x, r0 + 2, P.R[2]); }
    // a rope belt knotted at the front, the drop-front flap's buttons
    for (let x = 0; x < S.w; x++) S.pc.set(x, r0 + 1, (x % 2) ? 0xb8a070 : 0x8a7048);
    for (let j = 0; j < 5; j++) { S.pc.set(X(S, 8), r0 + 2 + j, j % 2 ? 0xb8a070 : 0x8a7048); S.pc.set(X(S, 11), r0 + 2 + j, j % 2 ? 0x8a7048 : 0xb8a070); }
    for (const k of [-1, 1]) K.button(S, S.X(k * 16), S.Y(0.93), 0xd8ccb0);
    K.wear(S, P, P.sh.waist, 0.82);
  },
  leg: (S, P) => {
    const short = P.sh.legKind === 'shorts';
    const hemY = short ? -0.45 : -0.835;
    K.cloth(S, P, 'canvas', 0.06, hemY);
    K.vline(S, 90, 0.06, hemY, P.R[2], 0.6);
    K.wrinkles(S, P, [140, 220], -0.38, -0.5, 4, P.seed + 3);
    K.wrinkles(S, P, [-60, 60], hemY + 0.1, hemY + 0.01, 4, P.seed + 4);
    if (short) for (let x = 0; x < S.w; x++) { S.pc.set(x, Y(S, hemY) - 1, P.R[5]); S.pc.set(x, Y(S, hemY) - 2, P.R[3]); } // rolled up
    else K.hem(S, P, hemY + 0.008);
    // a knee patch
    if (ph(P.seed, 3, 3) < 0.6) { const R = ramp(mixHex(P.color, 0x8a7a5a, 0.5)); for (let y = Y(S, -0.4); y < Y(S, -0.48); y++) for (let x = X(S, -12); x < X(S, 12); x++) S.pc.set(x, y, y === Y(S, -0.4) || x === X(S, -12) ? 0x2a2018 : R[4]); }
    K.wear(S, P, -0.05, hemY);
  },
}, { leg: { kind: 'pants', thick: 0.009, flare: 0.012 } });
defGarment('sc_breeches', {
  pelvis: (S, P) => K.pantsTorso(S, P, 'wool', {}),
  leg: (S, P) => {
    const t = trims(P);
    K.cloth(S, P, 'wool', 0.06, -0.5);
    K.vline(S, 90, 0.06, -0.5, P.R[2], 0.6);
    for (let i = 0; i < 3; i++) K.button(S, S.X(96), S.Y(-0.42 - i * 0.025), GOLD);
    K.hem(S, P, -0.5 + 0.008, 2);
    // stockings below the knee
    const RS = ramp(t.shirt ?? 0xe8e2d4);
    for (let y = Y(S, -0.5) + 1; y < S.h; y++) for (let x = 0; x < S.w; x++) S.put(x, y, RS, 4 + K.weave(S, 'knit', x, y) * 0.6 + S.light(x, y) * 0.5);
  },
}, { leg: { kind: 'pants', thick: 0.007, flare: 0 } });

// ------------------------------------------------------------------ footwear
defGarment('sc_boots_tall', {
  foot: (S, P) => {
    K.shoe(S, P, 'dress');
    // the shaft (rows above the vamp): soft creased leather, a folded cuff at the very top
    const R = P.R, top = Math.round(S.h * (1 - 0.73));
    for (let y = 0; y < top; y++) for (let x = 0; x < S.w; x++) {
      const v = 1 - (y + 0.5) / S.h, cuff = v > 0.93;
      S.put(x, y, R, 3.7 + K.weave(S, 'leather', x, y) + (cuff ? 0.9 : 0) + (Math.abs(S.deg(x)) > 120 ? -0.7 : 0) + (Math.sin(y * 1.7 + x * 0.3) > 0.85 ? -0.8 : 0));
      if (Math.abs(v - 0.925) < 0.008) S.pc.set(x, y, R[1]);
    }
  },
}, {});
defGarment('sc_shoes_buckle', {
  foot: (S, P) => {
    K.shoe(S, P, 'dress');
    const x = X(S, 0), y = Math.round(S.h * (1 - 0.5));
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) if (Math.abs(i) === 2 || Math.abs(j) === 1) S.pc.set(x + i, y + j, j < 0 ? 0xe8e8e0 : 0xa8a8a0);
  },
  leg: (S, P) => { const t = trims(P); const RS = ramp(t.shirt ?? 0xe8e2d4); for (let y = Y(S, -0.5); y < S.h; y++) for (let x = 0; x < S.w; x++) S.put(x, y, RS, 4 + K.weave(S, 'knit', x, y) * 0.6); },
}, {});

/** shorthand used by the look mapper */
export const lp = (tex: string, color: number, extra: Partial<LookPart> = {}, t?: Trims): LookPart => ({ tex, color, ...extra, ...(t ? { item: trimItem(t) } : {}) });
