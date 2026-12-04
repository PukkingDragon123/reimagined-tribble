// Pixel-art finishing: Oklab k-means palettes, palette mapping (optional ordered dither), hue-shifted ramps,
// box downsampling and a light unsharp pass. All buffers are linear RGB floats (n * 3).
import { l2s, canvas } from './img.js';

const cbrt = Math.cbrt;
export function oklab(r, g, b, o = [0, 0, 0], i = 0) {
  const l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  o[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  o[i + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  o[i + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return o;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0), (s >>> 8) / 16777216); }

/**
 * k-means palette in Oklab. rgb: linear floats; a: optional alpha (pixels under 0.5 ignored).
 * Returns the palette as linear rgb triples, sorted dark -> light.
 */
export function palette(rgb, a, K, seed = 7, iters = 12) {
  const n = rgb.length / 3; const R = rng(seed);
  const idx = []; for (let i = 0; i < n; i++) if (!a || a[i] >= 0.5) idx.push(i);
  const step = Math.max(1, Math.floor(idx.length / 24000)); const S = [];
  for (let k = 0; k < idx.length; k += step) S.push(idx[k]);
  const m = S.length; const P = new Float32Array(m * 3); const L = new Float32Array(m * 3);
  for (let k = 0; k < m; k++) { const i = S[k]; P[k * 3] = rgb[i * 3]; P[k * 3 + 1] = rgb[i * 3 + 1]; P[k * 3 + 2] = rgb[i * 3 + 2]; oklab(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], L, k * 3); }
  K = Math.min(K, m);
  // k-means++ seeding
  const C = new Float32Array(K * 3); const D = new Float32Array(m).fill(1e9);
  let first = Math.floor(R() * m); C.set(L.subarray(first * 3, first * 3 + 3), 0);
  for (let c = 1; c < K; c++) {
    let sum = 0;
    for (let k = 0; k < m; k++) { const dx = L[k * 3] - C[(c - 1) * 3], dy = L[k * 3 + 1] - C[(c - 1) * 3 + 1], dz = L[k * 3 + 2] - C[(c - 1) * 3 + 2]; const d = dx * dx + dy * dy + dz * dz; if (d < D[k]) D[k] = d; sum += D[k]; }
    let t = R() * sum, pick = m - 1; for (let k = 0; k < m; k++) { t -= D[k]; if (t <= 0) { pick = k; break; } }
    C.set(L.subarray(pick * 3, pick * 3 + 3), c * 3);
  }
  const asg = new Int32Array(m); const acc = new Float64Array(K * 6); const cnt = new Int32Array(K);
  for (let it = 0; it < iters; it++) {
    acc.fill(0); cnt.fill(0);
    for (let k = 0; k < m; k++) {
      let best = 0, bd = 1e9;
      for (let c = 0; c < K; c++) { const dx = L[k * 3] - C[c * 3], dy = L[k * 3 + 1] - C[c * 3 + 1], dz = L[k * 3 + 2] - C[c * 3 + 2]; const d = dx * dx * 1.4 + dy * dy + dz * dz; if (d < bd) { bd = d; best = c; } }
      asg[k] = best; cnt[best]++;
      acc[best * 6] += L[k * 3]; acc[best * 6 + 1] += L[k * 3 + 1]; acc[best * 6 + 2] += L[k * 3 + 2];
      acc[best * 6 + 3] += P[k * 3]; acc[best * 6 + 4] += P[k * 3 + 1]; acc[best * 6 + 5] += P[k * 3 + 2];
    }
    for (let c = 0; c < K; c++) if (cnt[c]) { C[c * 3] = acc[c * 6] / cnt[c]; C[c * 3 + 1] = acc[c * 6 + 1] / cnt[c]; C[c * 3 + 2] = acc[c * 6 + 2] / cnt[c]; }
  }
  const out = [];
  for (let c = 0; c < K; c++) if (cnt[c]) out.push({ L: C[c * 3], rgb: [acc[c * 6 + 3] / cnt[c], acc[c * 6 + 4] / cnt[c], acc[c * 6 + 5] / cnt[c]] });
  out.sort((x, y) => x.L - y.L);
  return out.map((o) => o.rgb);
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
/** map every pixel to its nearest palette colour (Oklab); `dither` nudges lightness by a 4x4 Bayer threshold */
export function mapTo(rgb, w, h, pal, dither = 0) {
  const PL = new Float32Array(pal.length * 3); pal.forEach((c, i) => oklab(c[0], c[1], c[2], PL, i * 3));
  const out = new Uint8Array(w * h); const o = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; oklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], o);
    if (dither) o[0] += BAYER[(y & 3) * 4 + (x & 3)] * dither;
    let best = 0, bd = 1e9;
    for (let c = 0; c < pal.length; c++) { const dx = o[0] - PL[c * 3], dy = o[1] - PL[c * 3 + 1], dz = o[2] - PL[c * 3 + 2]; const d = dx * dx * 1.4 + dy * dy + dz * dz; if (d < bd) { bd = d; best = c; } }
    out[i] = best;
  }
  return out;
}
/** indices + palette (+ binary alpha) -> canvas */
export function indexedCanvas(w, h, idx, pal, a = null, aCut = 0.5, soft = false) {
  const c = canvas(w, h); const g = c.getContext('2d'); const im = g.createImageData(w, h); const d = im.data;
  const S = pal.map((p) => [l2s(p[0]), l2s(p[1]), l2s(p[2])]);
  for (let i = 0; i < w * h; i++) {
    if (a && a[i] < aCut) continue;
    const s = S[idx[i]]; d[i * 4] = s[0]; d[i * 4 + 1] = s[1]; d[i * 4 + 2] = s[2]; d[i * 4 + 3] = soft && a ? Math.round(Math.min(1, a[i]) * 255) : 255;
  }
  g.putImageData(im, 0, 0); return c;
}
/** quantise linear rgb (+alpha) to K colours; returns { canvas, idx, pal } */
export function quantise(rgb, w, h, K, o = {}) {
  const pal = o.pal || palette(rgb, o.alpha, K, o.seed ?? 7);
  const idx = mapTo(rgb, w, h, pal, o.dither ?? 0);
  return { canvas: indexedCanvas(w, h, idx, pal, o.alpha, o.aCut ?? 0.5, o.soft), idx, pal };
}

/** area-average downsample of an S x S (or w x h) linear buffer by an integer factor */
export function boxDown(src, w, h, f, ch = 3) {
  const W = Math.floor(w / f), H = Math.floor(h / f); const out = new Float32Array(W * H * ch); const k = 1 / (f * f);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    for (let c = 0; c < ch; c++) {
      let s = 0; for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += src[((y * f + j) * w + x * f + i) * ch + c];
      out[(y * W + x) * ch + c] = s * k;
    }
  }
  return out;
}
/** unsharp mask (wrapping, for tiles) */
export function sharpen(rgb, w, h, amt = 0.4, wrap = true) {
  const out = new Float32Array(rgb.length);
  const at = (x, y, c) => { if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); } return rgb[(y * w + x) * 3 + c]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    const v = at(x, y, c); const b = (at(x - 1, y, c) + at(x + 1, y, c) + at(x, y - 1, c) + at(x, y + 1, c)) * 0.25;
    out[(y * w + x) * 3 + c] = Math.max(0, v + (v - b) * amt);
  }
  return out;
}
/** pixel-art grade: shadows drift cool, lights drift warm (hue-shifted ramps), in place */
export function hueShift(rgb, amt = 1) {
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2]; const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sh = Math.max(0, 1 - Y / 0.08) * 0.35 * amt, hi = Math.max(0, Math.min(1, (Y - 0.25) / 0.5)) * 0.12 * amt;
    rgb[i] = r * (1 - sh * 0.35) * (1 + hi * 0.6); rgb[i + 1] = g * (1 - sh * 0.15) * (1 + hi * 0.35); rgb[i + 2] = b * (1 + sh * 0.5) * (1 - hi * 0.3);
  }
  return rgb;
}
