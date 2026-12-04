// Image helpers for the bake page: loading, float buffers, sRGB <-> linear, blur, encoding.
export const CACHE = '/tools/ui-assets/.cache/';

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export async function loadImg(url) { const im = new Image(); im.crossOrigin = 'anonymous'; im.src = url; await im.decode(); return im; }
/** draw (and resample) an image into w x h and return its RGBA bytes */
export function pixels(src, w, h) {
  const c = canvas(w, h); const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h); return g.getImageData(0, 0, w, h).data;
}
const S2L = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; S2L[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export const s2l = (b) => S2L[b];
const L2S = new Uint8ClampedArray(4097); for (let i = 0; i <= 4096; i++) { const c = i / 4096; L2S[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
export const l2s = (v) => L2S[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096) | 0];

/** load a material's maps (diff / nor / rough / ao / metal) resampled to size x size; linear albedo, unit normals */
export async function loadMaps(src, size) {
  const base = CACHE + src + '/';
  const get = async (k) => { try { return pixels(await loadImg(base + k + '.jpg'), size, size); } catch { return null; } };
  const [d, n, r, a, m] = await Promise.all([get('diff'), get('nor'), get('rough'), get('ao'), get('metal')]);
  if (!d) throw new Error('no albedo for ' + src);
  const N = size * size; const alb = new Float32Array(N * 3), nor = new Float32Array(N * 3), rough = new Float32Array(N), ao = new Float32Array(N), metal = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    alb[i * 3] = S2L[d[i * 4]]; alb[i * 3 + 1] = S2L[d[i * 4 + 1]]; alb[i * 3 + 2] = S2L[d[i * 4 + 2]];
    if (n) { let x = n[i * 4] / 127.5 - 1, y = n[i * 4 + 1] / 127.5 - 1, z = n[i * 4 + 2] / 127.5 - 1; const l = Math.hypot(x, y, z) || 1; nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l; }
    else nor[i * 3 + 2] = 1;
    rough[i] = r ? r[i * 4] / 255 : 0.6; ao[i] = a ? a[i * 4] / 255 : 1; metal[i] = m ? m[i * 4] / 255 : 0;
  }
  return { size, alb, nor, rough, ao, metal };
}

/** float RGBA (linear, premultiplied = false) -> canvas */
export function toCanvas(w, h, rgba) {
  const c = canvas(w, h); const g = c.getContext('2d'); const im = g.createImageData(w, h); const d = im.data;
  for (let i = 0; i < w * h; i++) { d[i * 4] = l2s(rgba[i * 4]); d[i * 4 + 1] = l2s(rgba[i * 4 + 1]); d[i * 4 + 2] = l2s(rgba[i * 4 + 2]); d[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, rgba[i * 4 + 3])) * 255); }
  g.putImageData(im, 0, 0); return c;
}
export function resize(src, w, h) { const c = canvas(w, h); const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h); return c; }
/** halve repeatedly for a clean downsample */
export function downTo(src, w, h) {
  let c = src;
  while (c.width / 2 >= w * 1.01 && c.height / 2 >= h * 1.01) c = resize(c, Math.round(c.width / 2), Math.round(c.height / 2));
  return c.width === w && c.height === h ? c : resize(c, w, h);
}
/** gaussian-ish blur of a canvas (2d filter) */
export function blur(src, r) { const c = canvas(src.width, src.height); const g = c.getContext('2d'); g.filter = `blur(${r}px)`; g.drawImage(src, 0, 0); return c; }
export function alphaOf(c) { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; const a = new Float32Array(c.width * c.height); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255; return a; }
export function out(path, c, type = 'image/png', q = 0.9) { return { path, data: c.toDataURL(type, q) }; }

// small deterministic noise for wear / stains
export function hash2(x, y, s = 0) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y, s = 0, P = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (a) => (P ? ((a % P) + P) % P : a);
  const a = hash2(w(xi), w(yi), s), b = hash2(w(xi + 1), w(yi), s), c = hash2(w(xi), w(yi + 1), s), d = hash2(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, s = 0, oct = 4, P = 0) { let v = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { v += vnoise(x * f, y * f, s + i * 31, P ? P * f : 0) * a; t += a; a *= 0.5; f *= 2; } return v / t; }
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
