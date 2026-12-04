// CARD TEXT: names, numbers and the readable back, drawn once into canvas decals. Lettering gets a normal map made
// from its own coverage so it reads as engraved into (or raised from) the plate under the card's real lights.
// Fonts: Alagard (names, titles), NanoPlus (numbers, at integer pixel sizes), QuestSquare (rules), ScrollPixel (flavour).
import * as THREE from 'three';
import type { SkillDef } from '../data/types';
import { STYLE, heightToNormal, url } from './assets';

let fontsP: Promise<void> | null = null;
/** resolves once the card fonts are usable in canvas */
export function fontsReady(): Promise<void> {
  if (!fontsP) {
    const F = ['48px Alagard', '32px NanoPlus', '48px NanoPlus', '24px QuestSquare', '24px ScrollPixel', '16px RoyaltyMono'];
    fontsP = Promise.all(F.map((f) => document.fonts.load(f).catch(() => []))).then(() => undefined);
  }
  return fontsP;
}

function cv(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function blur(a: Float32Array, w: number, h: number, r: number) {
  const t = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; n++; } } t[y * w + x] = s / n; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++; } } a[y * w + x] = s / n; }
}

export interface Decal { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; aspect: number }
export interface LetterOpts { font: string; size: number; fill: string; mode: 'engrave' | 'emboss'; w: number; h: number; pixel?: boolean; spacing?: number; maxW?: number; stroke?: string; strokeW?: number; icon?: HTMLImageElement | null }
/** lettering decal: real colours + coverage alpha, normal map from the coverage (engrave: cut in; emboss: raised) */
export function letterDecal(text: string, o: LetterOpts): Decal {
  const W = o.w, H = o.h, c = cv(W, H), g = c.getContext('2d')!;
  let size = o.size;
  const set = () => { g.font = `${size}px ${o.font}`; (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${o.spacing ?? 0}px`; };
  set();
  const maxW = o.maxW ?? W * 0.92;
  const iw = () => (o.icon ? size * 0.95 + size * 0.22 : 0);
  while (g.measureText(text).width + iw() > maxW && size > 8) { size -= o.pixel ? 8 : 2; set(); }
  g.textAlign = 'left'; g.textBaseline = 'middle'; g.imageSmoothingEnabled = !o.pixel;
  const tw = g.measureText(text).width, total = tw + iw(), x0 = (W - total) / 2, y = H / 2 + size * 0.06;
  if (o.icon) { const s = size * 0.95; g.imageSmoothingEnabled = true; g.drawImage(o.icon, x0, H / 2 - s / 2, s, s); g.imageSmoothingEnabled = !o.pixel; }
  const tx = x0 + iw();
  if (o.stroke) { g.lineJoin = 'round'; g.strokeStyle = o.stroke; g.lineWidth = o.strokeW ?? size * 0.18; g.strokeText(text, tx, y); }
  g.fillStyle = o.fill; g.fillText(text, tx, y);
  // coverage -> height -> normals; shade the colours toward the cut walls
  const img = g.getImageData(0, 0, W, H), d = img.data, hgt = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) hgt[i] = d[i * 4 + 3] / 255;
  blur(hgt, W, H, Math.max(1, Math.round(size / 22)));
  if (o.mode === 'engrave') for (let i = 0; i < hgt.length; i++) hgt[i] = 1 - hgt[i];
  const nor = heightToNormal(hgt, W, H, size / 9, false);
  for (let i = 0; i < W * H; i++) { const k = 0.74 + 0.26 * Math.min(1, (o.mode === 'engrave' ? 1 - hgt[i] : hgt[i]) * 1.4); d[i * 4] *= k; d[i * 4 + 1] *= k; d[i * 4 + 2] *= k; }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(nor); normalMap.colorSpace = THREE.NoColorSpace; normalMap.anisotropy = 8;
  return { map, normalMap, aspect: W / H };
}

/** the name plate lettering of a card */
export function nameDecal(def: SkillDef): Decal {
  const s = STYLE[def.type].text;
  return letterDecal(def.name, { font: 'Alagard', size: 64, fill: s.fill, mode: s.mode, w: 640, h: 104, spacing: 1 });
}
/** the cost number on the gem (NanoPlus, light with a dark cut outline) */
export function costDecal(n: number, fill = '#fff6e0'): Decal {
  return letterDecal(String(n), { font: 'NanoPlus', size: 96, fill, stroke: '#2a1204', strokeW: 22, mode: 'emboss', w: 176, h: 144, pixel: true, maxW: 168 });
}
const iconCache = new Map<string, Promise<HTMLImageElement | null>>();
/** a game-icons glyph as a tinted image */
export function glyphImage(name: string, color: string): Promise<HTMLImageElement | null> {
  const k = name + color; let p = iconCache.get(k);
  if (!p) {
    p = fetch(url(`ui/glyph/${name}.svg`)).then((r) => r.text()).then((svg) => new Promise<HTMLImageElement | null>((res) => {
      const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null);
      im.src = 'data:image/svg+xml;base64,' + btoa(svg.replace(/fill="#000"/g, `fill="${color}"`));
    })).catch(() => null);
    iconCache.set(k, p);
  }
  return p;
}
/** a small stamped stat with its glyph (power / cooldown) */
export async function statDecal(text: string, fill: string, icon: string, mode: 'engrave' | 'emboss' = 'engrave'): Promise<Decal> {
  await fontsReady();
  const im = await glyphImage(icon, fill);
  return letterDecal(text, { font: 'NanoPlus', size: 48, fill, mode, w: 224, h: 64, pixel: true, maxW: 216, icon: im });
}
/** the cooldown count drawn over the picture (white, dark outline); redrawn into the same canvas */
export function countCanvas(): { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; draw(n: number): void } {
  const c = cv(128, 96), g = c.getContext('2d')!, t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { canvas: c, tex: t, draw(n: number) {
    g.clearRect(0, 0, 128, 96); g.font = '64px NanoPlus'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,6,4,0.95)'; g.lineWidth = 14; g.strokeText(String(n), 64, 50);
    g.fillStyle = '#f4ead4'; g.fillText(String(n), 64, 50); t.needsUpdate = true;
  } };
}

// ------------------------------------------------------------------------------------------------ the back
const imgCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImg(p: string): Promise<HTMLImageElement | null> {
  let r = imgCache.get(p);
  if (!r) { r = new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url(p); }); imgCache.set(p, r); }
  return r;
}
function wrapLines(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let line = '';
  for (const w of text.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}
const TARGET_LABEL: Record<string, string> = { enemy: 'One foe', area: 'Area', self: 'Self', ally: 'One ally', line: 'Line', cone: 'Cone' };

/** the card back: rules text, flavour and numbers, printed on aged parchment (512 x 716) */
export async function backTexture(def: SkillDef): Promise<THREE.CanvasTexture> {
  await fontsReady();
  const W = 512, H = 716, c = cv(W, H), g = c.getContext('2d')!, st = STYLE[def.type];
  const paper = await loadImg('ui/pbr/paper/diff.jpg');
  if (paper) { g.drawImage(paper, 0, 0, 1024, 1024, 0, 0, W, W * 1.4); } else { g.fillStyle = '#e8d8b8'; g.fillRect(0, 0, W, H); }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = st.backTint; g.fillRect(0, 0, W, H);
  // burnt, darker edges
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.72); vg.addColorStop(0, 'rgba(255,255,255,1)'); vg.addColorStop(1, 'rgba(120,84,48,1)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
  const ink = st.backInk;
  g.strokeStyle = ink; g.globalAlpha = 0.8; g.lineWidth = 4; g.strokeRect(22, 22, W - 44, H - 44); g.lineWidth = 1.5; g.strokeRect(32, 32, W - 64, H - 64); g.globalAlpha = 1;
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  // title (read in the hand at ~170 px wide: everything is big, Alagard for the words, NanoPlus for the numbers)
  let fs = 56; g.font = `${fs}px Alagard`; while (g.measureText(def.name).width > W - 90 && fs > 24) { fs -= 2; g.font = `${fs}px Alagard`; }
  g.fillText(def.name, W / 2, 96);
  g.font = '20px RoyaltyMono'; g.globalAlpha = 0.75;
  g.fillText(`${st.label.toUpperCase()} · ${(TARGET_LABEL[def.target] ?? def.target).toUpperCase()}`, W / 2, 130);
  g.globalAlpha = 1;
  // rule
  g.fillRect(70, 148, W - 140, 3); g.beginPath(); g.arc(W / 2, 149.5, 6, 0, Math.PI * 2); g.fill();
  // rules text
  let rs = 40; g.font = `${rs}px Alagard`; g.textAlign = 'center';
  let lines = wrapLines(g, def.desc, W - 96);
  while (lines.length > 4 && rs > 28) { rs -= 4; g.font = `${rs}px Alagard`; lines = wrapLines(g, def.desc, W - 96); }
  let y = 160 + rs * 1.15;
  for (const ln of lines) { g.fillText(ln, W / 2, y); y += rs * 1.15; }
  // numbers: label above, big number below, three columns
  y = Math.max(y + 18, 400);
  const stats: [string, string][] = [['Power', String(def.power)], ['Cooldown', def.cooldown + 's'], ['Range', def.range ? def.range + 'm' : '-']];
  if (def.radius) stats.push(['Radius', def.radius + 'm']);
  const cols = stats.length, cw = (W - 100) / cols;
  stats.forEach(([k, v], i) => {
    const x = 50 + cw * (i + 0.5);
    g.textAlign = 'center'; g.font = '20px RoyaltyMono'; g.globalAlpha = 0.7; g.fillText(k.toUpperCase(), x, y); g.globalAlpha = 1;
    g.font = '48px NanoPlus'; g.fillText(v, x, y + 46);
  });
  y += 84;
  // flavour
  if (def.flavor) {
    g.globalAlpha = 0.85; g.fillRect(110, y, W - 220, 2); g.globalAlpha = 1; y += 40;
    g.font = '32px ScrollPixel'; g.textAlign = 'center';
    for (const ln of wrapLines(g, def.flavor, W - 110).slice(0, 3)) { g.fillText(ln, W / 2, y); y += 32; }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
