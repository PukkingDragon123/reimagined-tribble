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
/** lettering decal: fill colour + alpha, normal map from the coverage (engraved: cut in; emboss: raised) */
export function letterDecal(text: string, o: { font: string; size: number; fill: string; mode: 'engrave' | 'emboss'; w: number; h: number; pixel?: boolean; spacing?: number; maxW?: number }): Decal {
  const W = o.w, H = o.h, c = cv(W, H), g = c.getContext('2d')!;
  let size = o.size;
  const set = () => { g.font = `${size}px ${o.font}`; (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${o.spacing ?? 0}px`; };
  set();
  const maxW = o.maxW ?? W * 0.92;
  while (g.measureText(text).width > maxW && size > 8) { size -= o.pixel ? 8 : 2; set(); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.imageSmoothingEnabled = !o.pixel;
  g.fillStyle = '#fff'; g.fillText(text, W / 2, H / 2 + size * 0.06);
  // coverage -> height -> normals
  const img = g.getImageData(0, 0, W, H), d = img.data, cov = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) cov[i] = d[i * 4 + 3] / 255;
  const hgt = cov.slice(); blur(hgt, W, H, Math.max(1, Math.round(size / 22)));
  if (o.mode === 'engrave') for (let i = 0; i < hgt.length; i++) hgt[i] = 1 - hgt[i];
  const nor = heightToNormal(hgt, W, H, size / 9, false);
  // fill colour with coverage as alpha, a touch darker toward the cut walls
  const col = new THREE.Color(o.fill), r = col.r * 255, gg = col.g * 255, b = col.b * 255;
  for (let i = 0; i < W * H; i++) { const k = 0.72 + 0.28 * Math.min(1, hgt[i] * 1.2 + (o.mode === 'engrave' ? 0.3 : 0)); d[i * 4] = r * k; d[i * 4 + 1] = gg * k; d[i * 4 + 2] = b * k; }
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
/** the cost number on the gem (NanoPlus, white with a dark cut) */
export function costDecal(n: number, fill = '#fff8e8'): Decal {
  return letterDecal(String(n), { font: 'NanoPlus', size: 96, fill, mode: 'emboss', w: 160, h: 128, pixel: true, maxW: 150 });
}
/** a small stamped stat (power / cooldown) */
export function statDecal(text: string, fill: string): Decal {
  return letterDecal(text, { font: 'NanoPlus', size: 48, fill, mode: 'engrave', w: 192, h: 64, pixel: true, maxW: 186 });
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
const OWNER_LABEL: Record<string, string> = { captain: 'Captain', crew: 'Crew', companion: 'Companion' };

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
  // title
  let fs = 46; g.font = `${fs}px Alagard`; while (g.measureText(def.name).width > W - 100 && fs > 20) { fs -= 2; g.font = `${fs}px Alagard`; }
  g.fillText(def.name, W / 2, 92);
  g.font = '16px RoyaltyMono'; g.globalAlpha = 0.75;
  g.fillText(`${st.label.toUpperCase()}  ·  ${(OWNER_LABEL[def.owner] ?? def.owner).toUpperCase()}  ·  ${(TARGET_LABEL[def.target] ?? def.target).toUpperCase()}`, W / 2, 124);
  g.globalAlpha = 1;
  // rule
  g.fillRect(70, 142, W - 140, 2); g.beginPath(); g.arc(W / 2, 143, 5, 0, Math.PI * 2); g.fill();
  // rules text
  g.font = '24px QuestSquare'; g.textAlign = 'left';
  let y = 190;
  for (const ln of wrapLines(g, def.desc, W - 110)) { g.fillText(ln, 55, y); y += 30; }
  // numbers
  y = Math.max(y + 20, 380);
  const stats: [string, string][] = [['Power', String(def.power)], ['Energy', String(def.energy)], ['Cooldown', def.cooldown + 's'], ['Range', def.range ? def.range + 'm' : '-']];
  if (def.radius) stats.push(['Radius', def.radius + 'm']);
  g.font = '16px RoyaltyMono';
  stats.forEach(([k, v], i) => {
    const col = i % 2, row = Math.floor(i / 2), x = col ? W / 2 + 18 : 55, yy = y + row * 34;
    g.textAlign = 'left'; g.globalAlpha = 0.7; g.fillText(k.toUpperCase(), x, yy); g.globalAlpha = 1;
    g.textAlign = 'right'; g.font = '32px NanoPlus'; g.fillText(v, x + (W / 2 - 75), yy + 4); g.font = '16px RoyaltyMono';
  });
  y += Math.ceil(stats.length / 2) * 34 + 24;
  // flavour
  if (def.flavor) {
    g.globalAlpha = 0.85; g.fillRect(110, y - 6, W - 220, 1.5); g.globalAlpha = 1; y += 34;
    g.font = '24px ScrollPixel'; g.textAlign = 'center';
    for (const ln of wrapLines(g, def.flavor, W - 120)) { g.fillText(ln, W / 2, y); y += 28; }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
