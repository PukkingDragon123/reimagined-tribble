// Hand-painted pixel atlas for a segmented character. Every texel is painted in body space (we know the 3D point,
// normal, part and material under it), quantised to a short tone ramp with ordered dithering, then garment / material
// boundaries get a 1px selective ink line. The face block is painted by face.ts (expressions repaint only that rect).
import type { CharLook } from '../data/types';
import type { BuiltMesh, Face, Seg } from './mesh';
import type { Prop } from './body';
import { Pix, hexRGB, mix, tone, rampInto, inkOf, lighten, darken, h2, vnoise, bayer, lum, type RGB } from './pix';
import { paintFace, type FaceState, type FaceSkin } from './face';

export interface Pal {
  skin: RGB; skinDk: RGB; blush: RGB; hair: RGB; beard: RGB; prim: RGB; sec: RGB; acc: RGB; white: RGB; dark: RGB;
  shirt: RGB; trousers: RGB; boots: RGB; leather: RGB; metal: RGB; iron: RGB; steel: RGB; brass: RGB; gold: RGB; wood: RGB;
  eye: RGB; lining: RGB; hat: RGB; fur2: RGB; feather: RGB; featherTip: RGB; glow: RGB; fin: RGB;
}

export function palette(look: CharLook): Pal {
  const x = look.extra || {};
  const skin = hexRGB(look.skin, [232, 185, 143]);
  const [p0, p1, p2] = look.colors || ['#a3242b', '#2f2a3a', '#d9a441'];
  const prim = hexRGB(p0), sec = hexRGB(p1), acc = hexRGB(p2);
  const old = x.age === 'old';
  const hair = hexRGB(look.hairColor ?? (look.race === 'skyborn' ? '#e8e0f0' : '#3a2a20'));
  const beard = x.beardColor ? hexRGB(x.beardColor) : old ? [236, 232, 224] as RGB : hair;
  const eyeById: Record<string, RGB> = { human: [92, 62, 40], gillfolk: [236, 176, 52], beastkin: [214, 146, 40], giant: [70, 96, 120], skyborn: [128, 92, 196], cogborn: [90, 230, 240] };
  const eye = x.eyeColor ? hexRGB(x.eyeColor) : eyeById[look.race] ?? [80, 60, 40];
  const coatHat = look.hat === 'tricorn' || look.hat === 'bicorne';
  return {
    skin, skinDk: mix(skin, [90, 40, 60], 0.3), blush: mix(skin, [232, 96, 96], 0.4), hair, beard, prim, sec, acc,
    white: [226, 220, 204], dark: [44, 38, 52], shirt: x.shirt ? hexRGB(x.shirt) : [222, 212, 192],
    trousers: x.trousers ? hexRGB(x.trousers) : look.outfit === 'captainCoat' || look.outfit === 'uniform' ? sec : mix(sec, [60, 50, 50], 0.25),
    boots: x.boots ? hexRGB(x.boots) : [62, 44, 40], leather: [118, 74, 44], metal: [156, 162, 176], iron: [74, 74, 86], steel: [204, 212, 222],
    brass: [212, 160, 66], gold: [240, 192, 76], wood: [136, 92, 54], eye,
    lining: x.lining ? hexRGB(x.lining) : mix(darken(acc, 0.25), prim, 0.25),
    hat: x.hatColor ? hexRGB(x.hatColor) : coatHat ? [46, 38, 50] : look.hat === 'chef' ? [228, 224, 214] : look.hat === 'hood' ? prim : look.hat === 'cap' ? sec : prim,
    fur2: lighten(skin, 0.35), feather: x.feather ? hexRGB(x.feather) : look.race === 'skyborn' ? lighten(hair, 0.1) : mix(skin, [30, 30, 40], 0.5),
    featherTip: x.featherTip ? hexRGB(x.featherTip) : look.race === 'skyborn' ? mix(acc, [60, 60, 90], 0.35) : [24, 24, 34],
    glow: x.glowColor ? hexRGB(x.glowColor) : look.race === 'cogborn' ? [110, 240, 230] : [255, 200, 90],
    fin: x.finColor ? hexRGB(x.finColor) : mix(lighten(skin, 0.25), acc, 0.25),
  };
}

/** per-texel painting context (one shared object; no allocation in the loop) */
export interface Tx {
  x: number; y: number; z: number; nx: number; ny: number; nz: number; i: number; j: number;
  u: number; v: number; pw: number; ph: number; f: Face; s: Seg; part: string; mat: string; inner: boolean; kind: string;
  /** region id (garment layer; higher = on top) and glow (0 none, >0 static, <0 dynamic) */
  reg: number; glow: number; noInk: boolean;
}

const REG = { skin: 1, shirt: 3, vest: 4, trousers: 4, coat: 6, trim: 8, belt: 9, metal: 9, boots: 7, strap: 9, button: 10, hair: 5, mark: 2 };

export interface PaintCtx { P: Prop; L: CharLook; pal: Pal; seed: number; faceSkin?: FaceSkin }

export function paintAtlas(P: Prop, built: BuiltMesh, seed = 1): { pix: Pix; ctx: PaintCtx } {
  const L = P.look, pal = palette(L), S = built.size;
  const pix = new Pix(S);
  // clear to a mid tone of the skin (so any stray texel reads as body, not magenta)
  for (let k = 0; k < S * S; k++) { const q = k * 4; pix.d[q] = pal.skin[0]; pix.d[q + 1] = pal.skin[1]; pix.d[q + 2] = pal.skin[2]; pix.d[q + 3] = 255; }
  const ctx: PaintCtx = { P, L, pal, seed };
  const c = {} as Tx;
  const o = [0, 0, 0];
  const reg = new Uint8Array(S * S);
  for (const f of built.faces) {
    const r = f.rect!, s0 = f.s0!, r1 = f.r1!, dens = f.dens!, U = f.U!, V = f.V!, O = f.o!;
    const iw = r.w - 2, ih = r.h - 2;
    c.f = f; c.s = f.seg; c.part = f.seg.part; c.mat = f.seg.mat; c.inner = !!f.inner; c.kind = f.kind; c.pw = iw; c.ph = ih;
    c.nx = f.N[0]; c.ny = f.N[1]; c.nz = f.N[2];
    for (let jj = 0; jj < r.h; jj++) for (let ii = 0; ii < r.w; ii++) {
      // pad texels paint like their nearest interior texel
      const li = Math.min(iw - 1, Math.max(0, ii - 1)), lj = Math.min(ih - 1, Math.max(0, jj - 1));
      const su = s0 + (li + 0.5) / dens, sv = r1 - (lj + 0.5) / dens;
      c.x = O[0] + U[0] * su + V[0] * sv; c.y = O[1] + U[1] * su + V[1] * sv; c.z = O[2] + U[2] * su + V[2] * sv;
      c.u = (li + 0.5) / iw; c.v = (lj + 0.5) / ih; c.i = r.x! + ii; c.j = r.y! + jj;
      c.reg = 0; c.glow = 0; c.noInk = false;
      paintTexel(ctx, c, o);
      const p = (c.j * S + c.i) * 4;
      pix.d[p] = o[0]; pix.d[p + 1] = o[1]; pix.d[p + 2] = o[2];
      pix.d[p + 3] = c.glow > 0 ? 255 - Math.round(Math.min(1, c.glow) * 127) : c.glow < 0 ? 127 - Math.round(Math.min(1, -c.glow) * 127) : 255;
      reg[c.j * S + c.i] = c.noInk ? 0 : c.reg;
    }
    // selective ink: a texel touching a higher garment layer inside the same face darkens
    for (let jj = 1; jj < r.h - 1; jj++) for (let ii = 1; ii < r.w - 1; ii++) {
      const i = r.x! + ii, j = r.y! + jj, k = j * S + i, me = reg[k];
      if (!me) continue;
      const up = Math.max(jj > 1 ? reg[k - S] : 0, jj < r.h - 2 ? reg[k + S] : 0, ii > 1 ? reg[k - 1] : 0, ii < r.w - 2 ? reg[k + 1] : 0);
      if (up > me) {
        const q = k * 4; const ink = inkOf([pix.d[q], pix.d[q + 1], pix.d[q + 2]]);
        pix.d[q] = pix.d[q] * 0.25 + ink[0] * 0.75; pix.d[q + 1] = pix.d[q + 1] * 0.25 + ink[1] * 0.75; pix.d[q + 2] = pix.d[q + 2] * 0.25 + ink[2] * 0.75;
      }
    }
  }
  if (built.block) {
    const B = built.block, fc = {} as Tx, fo = [0, 0, 0];
    fc.nx = 0; fc.ny = 0; fc.nz = 1; fc.mat = 'head'; fc.part = 'face'; fc.kind = 'side'; fc.inner = false; fc.pw = B.w; fc.ph = B.h;
    fc.s = { data: {} } as Seg; fc.f = null as unknown as Face;
    ctx.faceSkin = (x, y, i, j, out) => {
      fc.x = x; fc.y = y; fc.z = P.zf; fc.i = i; fc.j = j; fc.u = (i - B.x) / B.w; fc.v = (j - B.y) / B.h; fc.reg = 0; fc.glow = 0;
      skinCol(ctx, fc, fo, 1.02 + 0.03 * (1 - fc.v)); out[0] = fo[0]; out[1] = fo[1]; out[2] = fo[2];
    };
    paintFace(pix, B, ctx, defaultFace());
  }
  return { pix, ctx };
}

export const defaultFace = (): FaceState => ({ expr: 'neutral', blink: 0, mouth: 0, look: 0 });

// ------------------------------------------------------------------ texel painters
const tmp: number[] = [0, 0, 0];
function shadeK(c: Tx, base = 1) {
  // baked light: top / front lit, undersides darker; tiny value noise keeps flats alive
  return base + 0.11 * c.ny + 0.04 * c.nz + 0.03 * c.nx + (vnoise(c.x * 40, c.y * 40, 3) - 0.5) * 0.06;
}
function put(c: Tx, o: number[], col: RGB, k: number, reg = REG.coat, dither = 1) { tone(o, col, k, c.i, c.j, dither); c.reg = reg; }

export function paintTexel(X: PaintCtx, c: Tx, o: number[]) {
  const { pal, P } = X;
  const k = shadeK(c);
  switch (c.mat) {
    case 'body': return bodyTexel(X, c, o, k);
    case 'neck': return neckTexel(X, c, o, k);
    case 'head': return headTexel(X, c, o, k);
    case 'hand': return handTexel(X, c, o, k);
    case 'ear': return earTexel(X, c, o, k);
    case 'shoe': return shoeTexel(X, c, o, k);
    case 'hair': case 'braid': return hairTexel(X, c, o, k, pal.hair);
    case 'beard': return hairTexel(X, c, o, k, pal.beard);
    case 'fur': case 'tailfur': return furTexel(X, c, o, k);
    case 'feather': return featherTexel(X, c, o, k);
    case 'fin': {
      const sp = c.s.data?.spines && (Math.floor(c.u * c.pw) % 3 === 0);
      put(c, o, sp ? darken(pal.fin, 0.25) : pal.fin, k + 0.08 + (1 - c.v) * 0.08);
      return;
    }
    case 'snout': return snoutTexel(X, c, o, k);
    case 'nose': put(c, o, [36, 30, 36], k + (c.ny > 0.5 ? 0.25 : 0)); return;
    case 'beak': {
      const tip = c.v < 0.25 && c.kind === 'side';
      const base: RGB = X.L.extra?.gildedBeak ? (tip ? pal.gold : [58, 56, 70]) : tip ? [120, 118, 128] : [52, 50, 62];
      put(c, o, base, k + (c.ny > 0.3 ? 0.12 : 0) + (Math.abs(c.y - (P.noseY - 0.02 * P.hu)) < 0.6 / (c.f.dens || 100) ? -0.35 : 0));
      return;
    }
    case 'horn': put(c, o, [236, 224, 196], k + 0.05 - c.v * 0.12 + ((Math.floor(c.v * c.ph) % 3) === 0 ? -0.06 : 0)); return;
    case 'hat': return hatTexel(X, c, o, k);
    case 'straw': {
      const w = ((Math.floor(c.u * c.pw) + Math.floor(c.v * c.ph)) & 1) ? 1.04 : 0.92;
      put(c, o, [226, 190, 110], (k + 0.04) * w, REG.coat, 0.6);
      return;
    }
    case 'bandana': {
      const dot = ((Math.floor(c.u * c.pw) + 2 * Math.floor(c.v * c.ph)) % 5 === 0) && (Math.floor(c.v * c.ph) % 2 === 0);
      put(c, o, dot ? pal.white : pal.acc, k);
      return;
    }
    case 'hood': return garment(X, c, o, k, c.inner ? darken(pal.prim, 0.3) : pal.prim, 'robe');
    case 'coat': return garment(X, c, o, k, pal.prim, 'coat');
    case 'robe': return garment(X, c, o, k, pal.prim, 'robe');
    case 'apron': return garment(X, c, o, k, pal.prim, 'apron');
    case 'kilt': {
      const pleat = Math.floor(c.u * c.pw) % 3 === 0;
      return garment(X, c, o, k * (pleat ? 0.9 : 1), pal.sec, 'kilt');
    }
    case 'shirt': put(c, o, pal.shirt, k, REG.shirt); return;
    case 'trousers': put(c, o, pal.trousers, k, REG.trousers); return;
    case 'tasset': {
      const gap = Math.floor(c.u * c.pw) % 4 === 0;
      put(c, o, gap ? darken(pal.leather, 0.4) : pal.leather, k + (c.v > 0.85 ? -0.12 : 0), REG.belt);
      return;
    }
    case 'plate': {
      const seam = Math.floor(c.u * c.pw) % 5 === 0;
      put(c, o, seam ? darken(pal.prim, 0.35) : pal.prim, k + 0.05 + (c.v < 0.15 ? 0.12 : 0), REG.metal);
      return;
    }
    case 'cloth': return clothTexel(X, c, o, k);
    case 'leather': case 'wrap': case 'belt': {
      const base = c.mat === 'belt' ? pal.white : c.mat === 'wrap' ? [214, 200, 172] as RGB : pal.leather;
      let col = base;
      if (c.mat === 'wrap' && ((Math.floor(c.u * c.pw) + Math.floor(c.v * c.ph)) % 4 === 0)) col = darken(base, 0.2);
      if (c.s.data?.studs && (Math.floor(c.u * c.pw) % 4 === 1) && (Math.floor(c.v * c.ph) % 4 === 1)) { put(c, o, pal.brass, k + 0.15, REG.button); return; }
      if (c.s.data?.buckle && c.nz > 0.75 && Math.abs(c.x) < 0.045 * P.B) {
        const inner = Math.abs(c.x) < 0.025 * P.B && c.v > 0.3 && c.v < 0.7;
        put(c, o, inner ? base : pal.brass, k + 0.1, REG.button); return;
      }
      const stitch = (c.v < 0.18 || c.v > 0.82) && (Math.floor(c.u * c.pw) & 1);
      put(c, o, stitch ? lighten(col, 0.18) : col, k, REG.belt);
      return;
    }
    case 'rope': put(c, o, ((Math.floor(c.u * c.pw) + Math.floor(c.v * c.ph)) % 3 === 0) ? [140, 110, 70] : [196, 164, 112], k, REG.belt); return;
    case 'metal': case 'brass': case 'gold': case 'iron': case 'joint': case 'steel': return metalTexel(X, c, o, k);
    case 'wood': {
      const g = vnoise(c.x * 6 + c.z * 6, c.y * 90, 7);
      const col = c.s.data?.col ? c.s.data.col as RGB : pal.wood;
      put(c, o, g > 0.62 ? darken(col, 0.25) : col, k + (c.s.data?.gnarl && h2(c.i, c.j, 5) > 0.9 ? -0.15 : 0), REG.belt);
      return;
    }
    case 'bulb': put(c, o, lighten(pal.acc, 0.3), 1.1, REG.metal); c.glow = 1; return;
    default: put(c, o, [200, 0, 200], k);
  }
}

// skin with race surface (scales, fur, plating)
function skinCol(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P } = X;
  if (P.cog) {
    // plating: panel seams + rivets on the metal body
    const seam = Math.floor(c.v * c.ph) === 0 || Math.floor(c.u * c.pw) === 0;
    const rivet = (Math.floor(c.u * c.pw) % 5 === 2) && (Math.floor(c.v * c.ph) === 1 || Math.floor(c.v * c.ph) === c.ph - 2);
    put(c, o, rivet ? lighten(pal.skin, 0.4) : seam ? darken(pal.skin, 0.35) : pal.skin, k + 0.06 + (c.ny > 0.5 ? 0.1 : 0), REG.skin);
    return;
  }
  if (P.gill) {
    // scales: offset rows of little arcs; paler belly / front
    const si = Math.floor(c.u * c.pw), sj = Math.floor(c.v * c.ph);
    const row = sj % 3, col = (si + (Math.floor(sj / 3) & 1) * 2) % 4;
    const edge = row === 2 && col !== 0;
    const belly = c.nz > 0.6 && c.y < P.shoulderY && c.y > P.crotchY ? 0.35 : 0;
    put(c, o, mix(edge ? darken(pal.skin, 0.2) : pal.skin, [236, 240, 220], belly), k + (h2(si, sj, 4) > 0.93 ? 0.12 : 0), REG.skin);
    return;
  }
  if (P.beast) {
    // fur: short dithered streaks along the body; paler chest
    const streak = vnoise(c.x * 160, c.y * 22 + c.z * 160, 11) > 0.62;
    const chest = c.nz > 0.55 && c.y > P.waistY - 0.05 * P.torso && c.y < P.shoulderY ? 0.5 : 0;
    put(c, o, mix(streak ? darken(pal.skin, 0.18) : pal.skin, pal.fur2, chest), k, REG.skin);
    return;
  }
  // humans / giants / skyborn: smooth skin, a few freckles on giants
  const fr = P.giant && h2(c.i, c.j, 9) > 0.97 ? -0.08 : 0;
  put(c, o, pal.skin, k + fr, REG.skin, 0.7);
}

/** the outfit's paint over torso / arms / legs */
function bodyTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P, L } = X, B = P.B;
  const part = c.part, outfit = L.outfit;
  const arm = part === 'delt' || part === 'uarm' || part === 'farm';
  const leg = part === 'thigh' || part === 'calf' || part === 'shin';
  const torso = !arm && !leg;
  const ax = Math.abs(c.x), front = c.nz > 0.25;
  const bootY = P.kneeY - (P.kneeY - P.ankleY) * 0.32;
  // legs: trousers (+ boots for coat/uniform/armor), bare for some
  if (leg) {
    const bootsOn = ['captainCoat', 'uniform', 'armor'].includes(outfit);
    if (bootsOn && c.y < bootY + 0.01 * B) return put(c, o, pal.boots, k + 0.04 + (c.nz > 0.5 ? 0.06 : 0), REG.boots);
    if (outfit === 'harness') {
      // bare legs with shin wraps
      if (c.y < P.kneeY - 0.02 * B && c.y > P.ankleY + 0.02 * B) { const band = Math.floor((c.y * 60 + c.x * 20) * B) % 3 === 0; return put(c, o, band ? darken(pal.sec, 0.3) : pal.sec, k, REG.strap); }
      return skinCol(X, c, o, k);
    }
    if (outfit === 'plates') return skinCol(X, c, o, k);
    const rolled = outfit === 'vest' || outfit === 'rags';
    if (rolled && c.y < P.kneeY - (P.kneeY - P.ankleY) * 0.25) {
      if (outfit === 'rags' && c.y > P.kneeY - (P.kneeY - P.ankleY) * 0.25 - 0.02 * B * h2(Math.floor(c.x * 300), 3, 1)) return put(c, o, pal.trousers, k * 0.9, REG.trousers);
      return skinCol(X, c, o, k);
    }
    let col = pal.trousers;
    if (outfit === 'rags' && vnoise(c.x * 30, c.y * 30, 2) > 0.72) col = mix(col, [150, 120, 90], 0.5); // patches
    if (outfit === 'uniform' && Math.abs(c.nx) > 0.8 && c.nx * Math.sign(c.x || 1) > 0) col = pal.acc; // stripe
    return put(c, o, col, k, REG.trousers);
  }
  // arms
  if (arm) {
    const sleeve = (len: 'full' | 'short' | 'none' | 'rolled') => {
      if (len === 'none') return false;
      if (len === 'short') return c.y > P.shoulderY - P.arm * 0.28;
      if (len === 'rolled') return c.y > P.elbowY - 0.02 * B;
      return true;
    };
    const map: Record<string, 'full' | 'short' | 'none' | 'rolled'> = { captainCoat: 'full', uniform: 'full', robe: 'full', cookApron: 'rolled', vest: 'none', armor: 'none', rags: 'short', harness: 'none', plates: 'none' };
    if (sleeve(map[outfit] ?? 'full')) {
      const col = outfit === 'cookApron' ? stripes(c, pal) : outfit === 'rags' ? mix(pal.prim, [180, 170, 150], 0.3) : pal.prim;
      if (outfit === 'rags' && c.y < P.shoulderY - P.arm * 0.22 && h2(Math.floor(c.u * c.pw), 1, 7) > 0.5) return skinCol(X, c, o, k);
      return put(c, o, col, k, outfit === 'cookApron' ? REG.shirt : REG.coat);
    }
    return skinCol(X, c, o, k);
  }
  // torso
  const tY = (c.y - P.waistY) / Math.max(0.01, P.shoulderY - P.waistY); // 0 waist .. 1 shoulders
  switch (outfit) {
    case 'captainCoat': case 'uniform': {
      const uni = outfit === 'uniform';
      const openW = (uni ? 0.0 : 0.022 + 0.07 * Math.max(0, tY)) * B;
      // cross belts on the uniform
      if (uni) {
        const sl = (c.y - P.waistY) * 0.9;
        if ((Math.abs(c.x - sl + 0.02 * B) < 0.022 * B || Math.abs(-c.x - sl + 0.02 * B) < 0.022 * B) && c.y > P.waistY && Math.abs(c.nz) > 0.2) return put(c, o, pal.white, k, REG.strap);
        if (front && ax < 0.012 * B && c.y > P.waistY) return put(c, o, pal.acc, k, REG.trim);
      }
      if (front && c.y > P.pelvisY && ax < openW) {
        // shirt / waistcoat in the opening; a cravat at the throat
        if (c.y > P.shoulderY - 0.06 * B && ax < 0.03 * B) return put(c, o, pal.white, k + 0.05, REG.shirt);
        const wc = L.extra?.waistcoat ? hexRGB(L.extra.waistcoat) : mix(pal.sec, pal.acc, 0.25);
        const btn = ax < 0.008 * B && (Math.floor(c.y * 80 / B) % 3 === 0);
        return put(c, o, btn ? pal.gold : c.y > P.bustY ? pal.shirt : wc, k, btn ? REG.button : REG.vest);
      }
      if (front && ax < openW + 0.016 * B && c.y > P.pelvisY && !uni) return put(c, o, pal.acc, k + 0.08, REG.trim); // lapel trim
      if (front && !uni && ax < openW + 0.03 * B && ax > openW + 0.018 * B && c.y > P.pelvisY && Math.floor(c.y * 70 / B) % 4 === 0) return put(c, o, pal.gold, k + 0.1, REG.button);
      if (uni && front && ax > 0.03 * B && ax < 0.045 * B && c.y > P.waistY && Math.floor(c.y * 70 / B) % 4 === 0) return put(c, o, pal.gold, k + 0.1, REG.button);
      const worn = L.extra?.tattered && vnoise(c.x * 25, c.y * 25, 5) > 0.7 ? 0.86 : 1;
      return put(c, o, pal.prim, k * worn, REG.coat);
    }
    case 'cookApron': {
      // bib apron over a striped shirt
      const bib = front && ax < (0.06 + 0.05 * (1 - tY)) * B && c.y < P.bustY + 0.04 * B;
      const strap = (c.y > P.bustY - 0.02 * B) && Math.abs(ax - 0.06 * B) < 0.012 * B;
      const tie = !front && Math.abs(c.y - P.pelvisY - 0.04 * B) < 0.012 * B;
      if (bib || strap || tie || (c.y < P.pelvisY + 0.02 * B && c.nz > -0.2)) {
        const stain = vnoise(c.x * 40, c.y * 40, 8) > 0.8;
        return put(c, o, stain ? mix(pal.prim, [180, 140, 100], 0.4) : pal.prim, k + 0.04, REG.coat);
      }
      return put(c, o, stripes(c, pal), k, REG.shirt);
    }
    case 'vest': {
      // open vest over bare chest (fur / scales show through)
      const open = front && ax < (0.05 + 0.04 * tY) * P.B;
      if (c.y < P.pelvisY) return put(c, o, pal.trousers, k, REG.trousers);
      if (open) return skinCol(X, c, o, k);
      const edge = front && ax < (0.065 + 0.04 * tY) * B;
      return put(c, o, edge ? pal.acc : pal.prim, k, REG.vest);
    }
    case 'robe': {
      const edge = front && Math.abs(ax - 0.015 * B) < 0.012 * B && c.y > P.pelvisY;
      return put(c, o, edge ? pal.acc : pal.prim, k, edge ? REG.trim : REG.coat);
    }
    case 'armor': {
      // a padded gambeson shows under the cuirass
      const quilt = (Math.floor(c.u * c.pw) + Math.floor(c.v * c.ph)) % 4 === 0;
      return put(c, o, quilt ? darken(pal.sec, 0.2) : pal.sec, k, REG.shirt);
    }
    case 'rags': {
      if (c.y < P.pelvisY) return put(c, o, pal.trousers, k, REG.trousers);
      const torn = c.y < P.waistY - 0.01 * B + 0.04 * B * h2(Math.floor(c.x * 200), Math.floor(c.z * 200), 3);
      if (torn) return skinCol(X, c, o, k);
      const patch = vnoise(c.x * 22, c.y * 22, 12) > 0.75;
      return put(c, o, patch ? mix(pal.sec, pal.acc, 0.5) : mix(pal.prim, [170, 160, 140], 0.25), k, REG.shirt);
    }
    case 'harness': {
      // crossed straps on a bare chest, a brass ring where they cross
      const sl = c.y - (P.waistY + P.shoulderY) / 2;
      const d1 = Math.abs(c.x - sl * 0.9), d2 = Math.abs(-c.x - sl * 0.9);
      if (c.y < P.pelvisY) return put(c, o, pal.prim, k, REG.trousers);
      const ring = Math.hypot(c.x, sl) < 0.035 * B && Math.abs(c.nz) > 0.4;
      if (ring) return put(c, o, Math.hypot(c.x, sl) < 0.02 * B ? pal.skin : pal.acc, k + 0.12, REG.button);
      if ((d1 < 0.028 * B || d2 < 0.028 * B) && c.y > P.waistY - 0.04 * B) return put(c, o, pal.prim, k, REG.strap);
      return skinCol(X, c, o, k);
    }
    case 'plates': return skinCol(X, c, o, k);
  }
  return put(c, o, pal.prim, k, REG.coat);
}
function stripes(c: Tx, pal: Pal): RGB { return Math.floor(c.y * 55) % 3 === 0 ? pal.sec : pal.white; }

function neckTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P, L } = X;
  if ((P.gill || L.extra?.gills) && c.nz > -0.3 && Math.abs(c.nx) > 0.35) {
    const slit = Math.floor(c.v * c.ph * 1.0) % 3 === 1 && c.v > 0.2 && c.v < 0.85;
    if (slit) return put(c, o, [150, 50, 70], k - 0.1, REG.mark);
  }
  if (L.outfit === 'uniform' || L.outfit === 'robe') { if (c.v > 0.55) return put(c, o, L.outfit === 'robe' ? pal.prim : pal.white, k, REG.shirt); }
  if (L.outfit === 'captainCoat' && c.nz > 0.3 && c.v > 0.5) return put(c, o, pal.white, k, REG.shirt); // cravat
  skinCol(X, c, o, k - 0.06);
}

function headTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P, L } = X;
  const style = L.hair || 'none';
  if (P.cog) {
    // monitor casing: dark bezel round the screen, panel lines
    const seam = Math.floor(c.v * c.ph) === 1 && c.kind === 'side';
    return put(c, o, seam ? darken(pal.skin, 0.4) : pal.skin, k + 0.08, REG.metal);
  }
  // hairline: covered skull above it (or stubble when shaved)
  const hy = P.browY + 0.1 * P.hu - Math.max(0, -c.nz) * 0.22 * P.hu - Math.abs(c.nx) * 0.08 * P.hu;
  if (c.y > hy && style !== 'none' && !P.beast) {
    if (style === 'mohawk' || style === 'topknot') return put(c, o, mix(pal.skin, pal.hair, h2(c.i, c.j, 2) > 0.5 ? 0.45 : 0.25), k, REG.hair);
    return hairTexel(X, c, o, k, pal.hair);
  }
  if (style === 'none' && !P.beast && !P.gill && c.y > hy) {
    // bald: a shine spot
    const shine = c.ny > 0.6 && c.nz > 0.1;
    return skinCol(X, c, o, k + (shine ? 0.18 : 0));
  }
  skinCol(X, c, o, k);
}

function handTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P } = X;
  if (P.cog) return put(c, o, pal.iron, k + 0.06, REG.metal);
  if (P.beast && c.nz < -0.3 && c.part === 'palm') return put(c, o, [70, 50, 56], k, REG.mark); // paw pads
  if (P.gill && c.part === 'fingers' && Math.floor(c.u * c.pw) % 2 === 0) return put(c, o, mix(pal.skin, pal.fin, 0.6), k + 0.06, REG.skin); // webbing
  // finger separations on the knuckle block
  if (c.part === 'fingers' && c.kind === 'side' && Math.floor(c.u * c.pw) % 3 === 0 && c.v > 0.3) return skinCol(X, c, o, k - 0.14);
  skinCol(X, c, o, k);
}
function earTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal } = X;
  if (c.s.data?.inner && c.nz > 0.3 && c.u > 0.25 && c.u < 0.75 && c.v > 0.2) return put(c, o, mix(pal.skin, [230, 150, 150], 0.55), k, REG.mark);
  skinCol(X, c, o, k);
}
function shoeTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P, L } = X;
  if (P.cog) return put(c, o, pal.iron, k + 0.05, REG.metal);
  const bare = P.gill || (P.beast && L.outfit !== 'armor') || L.outfit === 'rags' || L.outfit === 'harness';
  if (bare) {
    if (c.part === 'toe' && c.nz > 0.5 && Math.floor(c.u * c.pw) % 2 === 0) return skinCol(X, c, o, k - 0.12);
    if (P.beast && c.part === 'toe' && c.v > 0.6 && c.nz > 0.3) return put(c, o, [236, 224, 196], k, REG.mark); // claws
    return skinCol(X, c, o, k);
  }
  const sole = c.y < 0.012 * P.B;
  const col = L.outfit === 'cookApron' ? [70, 50, 40] as RGB : pal.boots;
  if (!sole && c.part === 'foot' && c.nz > 0.3 && L.outfit !== 'plates' && Math.abs(c.x - Math.sign(c.x) * P.hipX) < 0.012 * P.B && L.outfit === 'captainCoat') return put(c, o, pal.brass, k + 0.1, REG.button); // buckle
  put(c, o, sole ? [36, 28, 30] : col, k + (c.ny > 0.5 ? 0.1 : 0), REG.boots);
}

function hairTexel(X: PaintCtx, c: Tx, o: number[], k: number, base: RGB) {
  // strands: vertical dithered streaks, a stepped anime shine band near the top
  const strand = vnoise(c.x * 220 + c.z * 220, c.y * 18, 13);
  let kk = k + (strand - 0.5) * 0.22;
  if (c.mat === 'braid') kk += ((Math.floor(c.v * c.ph) + Math.floor(c.u * c.pw)) % 3 === 0) ? -0.18 : 0;
  const shine = c.ny > 0.15 && c.ny < 0.75 && c.nz > -0.4 && vnoise(c.x * 60, c.z * 60, 3) > 0.45;
  if (shine) kk += 0.16;
  if (c.inner) kk -= 0.2;
  put(c, o, base, kk, REG.hair);
}
function furTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P } = X;
  let col = pal.skin;
  if (c.s.data?.ringed) {
    const t1z = -P.hipsZ * 0.9;
    const d = Math.hypot(c.z - t1z, c.y - P.hipY);
    col = Math.floor(d / (0.055 * P.B)) % 2 ? [40, 38, 44] : lighten(pal.skin, 0.35);
    if (c.s.data?.tip && c.v < 0.35) col = [36, 34, 40];
  }
  const streak = vnoise(c.x * 120, c.y * 30 + c.z * 120, 17) > 0.6;
  put(c, o, streak ? darken(col, 0.18) : col, k, REG.skin);
}
function featherTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal } = X;
  // rows of scalloped feathers; darker tips toward the trailing edge
  const px = c.u * c.pw, py = c.v * c.ph;
  const row = Math.floor(py / 4), sx = (px + (row & 1) * 2) % 4, sy = py % 4;
  const scallop = sy > 2.6 - Math.abs(sx - 2) * 0.5;
  const d = c.s.data || {};
  let col = pal.feather;
  if (d.primary || (d.rows && c.v > 0.7)) col = mix(pal.feather, pal.featherTip, Math.min(1, (c.v - (d.primary ? 0.2 : 0.7)) * 2.5));
  if (d.dark) col = darken(col, 0.25);
  if (c.inner || c.nz < -0.5) col = darken(col, 0.12);
  put(c, o, scallop ? darken(col, 0.3) : col, k + (d.covert ? 0.05 : 0), REG.hair);
}
function snoutTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, P } = X;
  const nose = c.s.data?.nose;
  const muzzle = lighten(pal.skin, P.beast && nose === 'raccoon' ? 0.45 : 0.2);
  if (nose === 'boar' && c.kind === 'top') {
    // the flat pig disc: pink with two nostrils
    const r = Math.hypot(c.u - 0.5, (c.v - 0.5) * 0.8);
    const nost = Math.hypot(Math.abs(c.u - 0.5) - 0.18, c.v - 0.5) < 0.1;
    return put(c, o, nost ? [60, 30, 40] : r > 0.42 ? darken(muzzle, 0.2) : mix(muzzle, [236, 150, 150], 0.55), k + 0.1, REG.mark);
  }
  if (nose === 'cat' && c.nz > 0.6 && c.y > P.noseY - 0.02 * P.hu && Math.abs(c.x) < 0.04 * P.hu) return put(c, o, [226, 120, 130], k, REG.mark);
  // mouth line underneath
  if (c.ny < -0.5) return put(c, o, darken(muzzle, 0.18), k, REG.skin);
  put(c, o, muzzle, k, REG.skin);
}
function hatTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal, L } = X;
  const d = c.s.data || {};
  let col = pal.hat;
  if (d.c === 'white') col = [228, 224, 214];
  if (d.dark) col = darken(col, 0.3);
  if (d.pat === 'pleat' && Math.floor(c.u * c.pw) % 3 === 0) return put(c, o, col, k - 0.1, REG.coat);
  // gold trim along brim edges and the band
  if (d.trim && (c.v < 0.12 || c.kind !== 'side')) { if (c.kind === 'side' && !c.inner) return put(c, o, L.extra?.hatTrim ? hexRGB(L.extra.hatTrim) : pal.acc, k + 0.1, REG.trim); }
  if (c.part === 'hatCrown' && c.v > 0.72 && (L.hat === 'tricorn' || L.hat === 'bicorne' || L.hat === 'cap')) return put(c, o, darken(col, 0.25), k, REG.coat); // band
  if (L.extra?.feathered && c.part === 'hatCrown' && c.nx > 0.6) return put(c, o, pal.acc, k, REG.trim);
  put(c, o, c.inner ? darken(col, 0.2) : col, k, REG.coat);
}
function garment(X: PaintCtx, c: Tx, o: number[], k: number, base: RGB, kind: string) {
  const { pal, P, L } = X;
  if (c.inner) return put(c, o, kind === 'coat' ? pal.lining : darken(base, 0.28), k - 0.05, REG.coat);
  const op = c.s.open;
  const px = 1 / (c.f.dens || 100);
  // trim along an opening edge and the hem
  if (op && kind !== 'apron') {
    let ang = Math.atan2(c.x, c.z) - op[0]; ang = Math.atan2(Math.sin(ang), Math.cos(ang));
    const r = Math.hypot(c.x, c.z);
    if ((Math.abs(ang) - op[1]) * r < 2.2 * px) return put(c, o, kind === 'kilt' ? darken(base, 0.3) : pal.acc, k + 0.06, REG.trim);
  }
  const hemY = c.f.pts.reduce((m, p) => Math.min(m, p[1]), 1e9);
  if (c.y - hemY < 1.6 * px && c.kind === 'side') {
    const torn = L.extra?.tattered && h2(Math.floor(c.x * 300 + c.z * 300), 1, 3) > 0.5;
    return put(c, o, torn ? darken(base, 0.45) : kind === 'coat' || kind === 'robe' ? pal.acc : darken(base, 0.2), k, REG.trim);
  }
  if (L.extra?.tattered && kind === 'coat' && c.y - hemY < 5 * px && h2(Math.floor(c.x * 260 + c.z * 260), 2, 3) > 0.72) return put(c, o, pal.lining, k - 0.2, REG.trim);
  if (kind === 'coat' && L.extra?.gilded && Math.floor(c.v * c.ph) % 6 === 3 && Math.floor(c.u * c.pw) % 2 === 0) return put(c, o, pal.gold, k, REG.button);
  if (kind === 'apron' && vnoise(c.x * 40, c.y * 40, 8) > 0.8) return put(c, o, mix(base, [180, 140, 100], 0.4), k, REG.coat);
  void P;
  put(c, o, base, k, REG.coat);
}
function clothTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal } = X;
  const d = c.s.data || {};
  const base: RGB = d.c ? (pal as any)[d.c] ?? pal.acc : pal.acc;
  if (d.pat === 'dots' && (Math.floor(c.u * c.pw) + Math.floor(c.v * c.ph) * 2) % 5 === 0) return put(c, o, pal.white, k, REG.belt);
  if (d.pat === 'sash' && Math.floor(c.v * c.ph) % 4 === 0) return put(c, o, darken(base, 0.22), k, REG.belt);
  if (d.pat === 'cockade') { const r = Math.hypot(c.u - 0.5, c.v - 0.5); return put(c, o, r < 0.18 ? pal.gold : r < 0.32 ? pal.white : base, k + 0.05, REG.trim); }
  put(c, o, base, k, REG.belt);
}
function metalTexel(X: PaintCtx, c: Tx, o: number[], k: number) {
  const { pal } = X;
  const m = c.mat;
  let base = m === 'brass' ? pal.brass : m === 'gold' ? pal.gold : m === 'iron' || m === 'joint' ? pal.iron : m === 'steel' ? pal.steel : pal.metal;
  const d = c.s.data || {};
  if (d.c) base = (pal as any)[d.c] ?? base;
  // stepped specular streak + rivets
  let kk = k + 0.06;
  if (c.ny > 0.4 || (c.nz > 0.5 && c.v < 0.25)) kk += 0.14;
  if (d.edge && c.kind === 'side' && (c.u < 0.2 || c.u > 0.8)) kk += 0.2;
  if (d.rivets && (Math.floor(c.u * c.pw) % 5 === 2) && (Math.floor(c.v * c.ph) === 1 || Math.floor(c.v * c.ph) === c.ph - 2)) { put(c, o, lighten(base, 0.35), kk + 0.1, REG.button); return; }
  if (d.rivets && (Math.floor(c.v * c.ph) === 0 || Math.floor(c.v * c.ph) === c.ph - 1)) kk -= 0.18;
  if (d.fringe && c.v > 0.5) { put(c, o, Math.floor(c.u * c.pw) % 2 ? pal.gold : darken(pal.gold, 0.3), kk, REG.trim); return; }
  if (d.pan && c.kind === 'top') { const r = Math.hypot(c.u - 0.5, c.v - 0.5); put(c, o, r > 0.42 ? lighten(base, 0.1) : darken(base, 0.25), kk - (r < 0.3 ? 0.1 : 0), REG.metal); return; }
  put(c, o, base, kk, REG.metal);
}

/** recolour helper for portraits / debugging: average colour of a palette entry */
export const lumOf = (c: RGB) => lum(c);
export { rampInto, bayer };
void tmp;
