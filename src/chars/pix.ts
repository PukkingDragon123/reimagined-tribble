// Pixel buffer + colour helpers for the hand-painted character atlases (crunchy pixel art: limited tone ramps,
// ordered dithering, selective dark outlines). Colours are [r, g, b] in sRGB 0..255.
import * as THREE from 'three';

export type RGB = [number, number, number];
export const hexRGB = (h: string | number | undefined, fb: RGB = [200, 0, 200]): RGB => {
  if (h == null) return fb;
  if (typeof h === 'number') return [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const s = h.replace('#', '');
  const v = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
  return isNaN(v) ? fb : [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
export const rgbHex = (c: RGB) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
export const lum = (a: RGB) => a[0] * 0.299 + a[1] * 0.587 + a[2] * 0.114;
export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** integer hash -> [0, 1) */
export function h2(x: number, y: number, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x: number, y: number, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (i: number, j: number) => (BAYER[(j & 3) * 4 + (i & 3)] + 0.5) / 16;

const SHADOW: RGB = [58, 40, 96];   // shadows lean cool violet
const LIGHT: RGB = [255, 236, 196]; // lights lean warm
/**
 * Pixel-art tone: the colour at brightness k (1 = base), quantised to a 4-step ramp with ordered dithering
 * between steps. Shadows shift hue toward violet, lights toward warm cream.
 */
export function tone(o: Float32Array | number[], col: RGB, k: number, i: number, j: number, dither = 1) {
  // ramp steps; dither only in a narrow band round each midpoint so flats stay flat
  const st = TONE_STEPS;
  let lo = 0;
  while (lo < 2 && k > st[lo + 1]) lo++;
  const a = st[lo], b = st[lo + 1];
  const f = clamp01((k - a) / (b - a));
  const q = f > 0.5 + (bayer(i, j) - 0.5) * 0.46 * dither ? b : a;
  rampInto(o, col, q);
  return o;
}
const TONE_STEPS = [0.6, 0.8, 1.0, 1.15];
/** exact ramp colour (no dither) */
export function rampInto(o: Float32Array | number[], col: RGB, q: number) {
  if (q < 1) {
    const d = 1 - q;
    const s = mix(col, mul(SHADOW, lum(col) / 160 + 0.25), d * 0.55);
    o[0] = s[0] * (1 - d * 0.45); o[1] = s[1] * (1 - d * 0.45); o[2] = s[2] * (1 - d * 0.4);
  } else {
    const d = q - 1;
    o[0] = col[0] + (LIGHT[0] - col[0]) * d * 1.3; o[1] = col[1] + (LIGHT[1] - col[1]) * d * 1.3; o[2] = col[2] + (LIGHT[2] - col[2]) * d * 1.15;
  }
  return o;
}
/** dark selective-outline colour for col */
export const inkOf = (col: RGB): RGB => { const s = mix(col, SHADOW, 0.45); return [s[0] * 0.42, s[1] * 0.38, s[2] * 0.45]; };
export const lighten = (c: RGB, t: number): RGB => mix(c, [255, 250, 238], t);
export const darken = (c: RGB, t: number): RGB => mix(c, mul(SHADOW, 0.5), t);
export function put(o: Float32Array | number[], c: RGB) { o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }
export function over(o: Float32Array | number[], c: RGB, t: number) {
  if (t <= 0) return o; if (t > 1) t = 1;
  o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; return o;
}
/** hue-shift helper: rotate an RGB colour's hue a little (for palette variants) */
export function hueShift(c: RGB, deg: number): RGB {
  const col = new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);
  const hsl = { h: 0, s: 0, l: 0 }; col.getHSL(hsl);
  col.setHSL((hsl.h + deg / 360 + 1) % 1, hsl.s, hsl.l);
  return [col.r * 255, col.g * 255, col.b * 255];
}

/** An RGBA pixel buffer uploaded as a nearest-filtered DataTexture (row 0 = v 0; the mesher maps texels that way).
 *  Alpha is not opacity: it carries the glow mask (255 none, 128..254 static glow, 0..127 dynamic glow). */
export class Pix {
  w: number; h: number; d: Uint8ClampedArray;
  tex: THREE.DataTexture | null = null;
  constructor(w: number, h = w) {
    this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4);
  }
  set(x: number, y: number, c: ArrayLike<number>, a = 255) {
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const p = (y * this.w + x) * 4; this.d[p] = c[0]; this.d[p + 1] = c[1]; this.d[p + 2] = c[2]; this.d[p + 3] = a;
  }
  get(x: number, y: number): RGB { const p = (y * this.w + x) * 4; return [this.d[p], this.d[p + 1], this.d[p + 2]]; }
  copyFrom(o: Pix) { this.d.set(o.d); return this; }
  clone() { return new Pix(this.w, this.h).copyFrom(this); }
  flush() { if (this.tex) this.tex.needsUpdate = true; }
  texture() {
    if (!this.tex) {
      const t = new THREE.DataTexture(new Uint8Array(this.d.buffer), this.w, this.h, THREE.RGBAFormat);
      t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
      t.flipY = false; t.needsUpdate = true; this.tex = t;
    }
    return this.tex;
  }
  /** a canvas copy (opaque; for debugging / UI) */
  toCanvas(scale = 1) {
    const c = document.createElement('canvas'); c.width = this.w * scale; c.height = this.h * scale;
    const g = c.getContext('2d')!; const img = g.createImageData(this.w, this.h); img.data.set(this.d);
    for (let k = 3; k < img.data.length; k += 4) img.data[k] = 255;
    const t = document.createElement('canvas'); t.width = this.w; t.height = this.h; t.getContext('2d')!.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, c.width, c.height); return c;
  }
  dispose() { this.tex?.dispose(); this.tex = null; }
}
