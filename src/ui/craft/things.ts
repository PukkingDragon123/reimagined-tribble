// CRAFTED UI OBJECTS (Saltcrown's own pirate kit, built with the craft toolkit). Each export is a Builder for a Prop:
// it reads the element's size (and, where useful, where its DOM parts sit) and builds the object to match:
//   plaque(style)      buttons: a painted / carved / brass plate on a tarred backing board; hangs from a nail on rope
//   board(skin)        panels: framed plank boards, pinned parchment, blueprint, sailcloth, slate, stitched leather
//   nameplate(kind)    titles: brass plate screwed on (engraved) or a sawn plank (burned)
//   tag(kind)          toasts: a card tag with a brass grommet, hung on twine from a nail
//   slip()             choices / paper buttons: a torn parchment slip held by a brass tack
//   frame(kind)        portraits: a mitred oak picture frame with a brass name tab (never round)
//   logbook()          pause: the captain's log, open, two page blocks on stitched leather boards, silk ribbon
//   desk()             what the log lies on: a lamp-lit chart table of walnut planks
//   rail(get)          sliders: a tarred batten with a sunk brass track, gold inlay up to the value and a forged rider
//   roller()           scroll ends: the rolled-up parchment on a turned walnut rod with bead-and-cove finials
//   latch(get)         toggles: an iron hasp plate whose brass bolt shoots home through a staple when on
import * as THREE from 'three';
import { Surf, RAMP, TEXEL, pxTex, wood, planks, brass, iron, screw, rivet, nail, groove, parchment, leather, sailcloth, slate, waxSeal, ropeBand, hash2, fbm, type Ramp } from './surf';
import { slab, slabPoly, sheet, turned, rope, matte, sideMat, plainMat, mesh, inkHull, INKC } from './geo';
import { Spring, type Prop, type Builder } from './stage';

export const tw = (px: number) => Math.max(2, Math.round(px / TEXEL));
export function seedOf(s: string) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (Math.abs(h) % 997) + 1; }
/** paint a w x h (CSS px) surface and return its texture */
export function surfTex(w: number, h: number, fn: (S: Surf, W: number, H: number) => void) { const S = new Surf(tw(w), tw(h)); fn(S, S.w, S.h); return pxTex(S.toCanvas()); }
/** a child's box relative to the prop element's centre (CSS px; x right, y UP) */
export function rel(p: Prop, child: Element | null) {
  if (!child) return null; const z = 1; const a = p.el.getBoundingClientRect(), b = child.getBoundingClientRect(); if (!b.width && !b.height) return null;
  const sx = p.w / Math.max(1, a.width) * z, sy = p.h / Math.max(1, a.height) * z;
  const x0 = (b.left - a.left) * sx - p.w / 2, y0 = (b.top - a.top) * sy - p.h / 2, w = b.width * sx, h = b.height * sy;
  return { x: x0 + w / 2, y: -(y0 + h / 2), w, h };
}

// ---------------------------------------------------------------- hardware
const NAIL = () => turned([[0, 2.4], [2.3, 2.0], [2.9, 0.9], [2.5, 0], [0.8, 0], [0.8, -5], [0, -5.4]], 10, { smooth: false });
const TACK = () => turned([[0, 3.2], [2.2, 2.9], [3.6, 1.8], [3.8, 0.6], [3.2, 0], [0.6, 0], [0.6, -4], [0, -4.4]], 14);
/** an iron boat nail (head toward the camera) */
export function nailHead(parent: THREE.Object3D, x: number, y: number, z: number, s = 1, kind: 'iron' | 'brass' = 'iron') {
  const m = new THREE.Mesh(NAIL(), plainMat(kind, { tone: kind === 'iron' ? 3 : 4 })); m.rotation.x = Math.PI / 2; m.scale.setScalar(s); m.position.set(x, y, z); parent.add(m); inkHull(m, 0.7, INKC.iron); return m;
}
/** a domed brass tack */
export function tack(parent: THREE.Object3D, x: number, y: number, z: number, s = 1) {
  const m = new THREE.Mesh(TACK(), plainMat('brass', { tone: 4 })); m.rotation.x = Math.PI / 2; m.scale.setScalar(s); m.position.set(x, y, z); parent.add(m); inkHull(m, 0.7, INKC.brass); return m;
}
/** a hanging rope (or twine / chain-like iron) from the body's points up to the fixed nail at the hinge */
function hangers(p: Prop, pts: [number, number][], z: number, kind: 'rope' | 'twine' = 'rope', r = 1.7) {
  const hang = p.o.hang; if (hang == null) return;
  const top = new THREE.Vector3(p.hx, p.h / 2 + hang, z + 1);
  for (const [x, y] of pts) {
    const a = new THREE.Vector3(x, y, z); const mid = a.clone().lerp(top, 0.5); mid.z += 1.5;
    const m = rope([a, mid, top], r, kind); p.body.add(m); inkHull(m, 0.6, INKC.rope);
  }
  nailHead(p.fixed, p.hx, p.h / 2 + hang, z + 2, 1.05);
}

// ---------------------------------------------------------------- PLAQUE (buttons)
export type PlaqueStyle = 'brass' | 'wood' | 'red' | 'paper' | 'ink' | 'iron' | 'gold' | 'leather' | 'black' | 'teal';
const BACK: Record<string, { ramp: Ramp; side: any; ink: number }> = {
  walnut: { ramp: RAMP.walnut, side: 'walnut', ink: INKC.wood }, tar: { ramp: RAMP.tar, side: 'tar', ink: INKC.tar }, oak: { ramp: RAMP.oak, side: 'oak', ink: INKC.oak },
};
/** the backing board: one sawn plank, grain along its length, nailed at both ends */
function backBoard(p: Prop, w: number, h: number, d: number, kind: 'walnut' | 'tar' | 'oak', seed: number, nails = true) {
  const B = BACK[kind]; const small = h < 40;
  const tex = surfTex(w, h, (S, W, H) => { wood(S, 0, 0, W, H, B.ramp, { seed, knots: W > 40 ? 1 : 0, quiet: small, wear: 1 }); S.bevel(null, { lit: 2, dark: -2 }); if (nails && W > 30) { nail(S, 2, Math.round(H / 2) - 1); nail(S, W - 5, Math.round(H / 2) - 1); } });
  return mesh(slab(w, h, d, { shape: 'plank', cut: Math.min(6, h * 0.18), bevel: 2, seed }), [matte(tex), sideMat(B.side)], p.body, { ink: 1.2, inkColor: B.ink });
}
export function plaque(style: PlaqueStyle, o: { seed?: number } = {}): Builder {
  return (p) => {
    if (style === 'ink') return; // ink lettering on the page itself: no object
    if (style === 'paper') return slip()(p);
    const w = p.w, h = p.h, seed = o.seed ?? seedOf(p.el.textContent || style); const small = h < 40; const B = p.body;
    const inset = small ? 3 : 5, fd = small ? 3 : 4, bd = small ? 6 : 8; const fz = bd / 2 + fd / 2 - 0.6;
    const fw = w - inset * 2, fh = h - inset * 2;
    let face: THREE.Mesh | null = null;
    if (style === 'wood') {
      backBoard(p, w, h, bd, 'walnut', seed, false);
      const t = surfTex(fw, fh, (S, W, H) => { wood(S, 0, 0, W, H, RAMP.oak, { seed: seed + 3, base: 4, knots: 1, quiet: true }); S.bevel(null, { lit: 2, dark: -2 }); if (H > 12) groove(S, 0, 0, W, H, 2, { cut: 2, deep: 1, lip: 5 }); if (W > 30) { nail(S, 2, Math.round(H / 2) - 1); nail(S, W - 5, Math.round(H / 2) - 1); } });
      face = mesh(slab(fw, fh, fd, { shape: 'chamfer', cut: small ? 3 : 5, bevel: 1.2 }), [matte(t), sideMat('oak')], B, { ink: 0.9, inkColor: INKC.oak });
    } else if (style === 'brass' || style === 'gold' || style === 'teal') {
      backBoard(p, w, h, bd, style === 'gold' ? 'tar' : 'walnut', seed, false);
      const t = surfTex(fw, fh, (S, W, H) => {
        brass(S, 0, 0, W, H, { seed, ramp: style === 'gold' ? RAMP.gold : RAMP.brass, patina: style === 'teal' ? 1.4 : 0.12, base: style === 'gold' ? 3 : 3 }); S.bevel(null, { lit: 2, dark: -2 });
        if (H > 12) groove(S, 0, 0, W, H, 2, { cut: 2, deep: 1, lip: 5 });
        if (W > 30) { screw(S, 3, Math.round(H / 2) - 2, RAMP.brass, 0); screw(S, W - 7, Math.round(H / 2) - 2, RAMP.brass, 1); }
      });
      face = mesh(slab(fw, fh, fd, { shape: 'notch', cut: 4, bevel: 1.2 }), [matte(t, { k: 1.02 }), sideMat('brass')], B, { ink: 0.9, inkColor: INKC.brass });
    } else if (style === 'red') {
      backBoard(p, w, h, bd, 'tar', seed, false);
      const t = surfTex(fw, fh, (S, W, H) => {
        S.rect(0, 0, W, H, RAMP.lacquer, (x, y) => 3 + ((x * 0.5 + y) > H * 0.9 && (x * 0.5 + y) < H * 1.25 ? 1 : 0) - (fbm(x * 0.2, y * 0.2, seed) > 0.68 ? 1 : 0) - (hash2(x >> 2, y >> 1, seed) > 0.95 ? 1 : 0));
        // chipped paint showing the wood under it
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const e = Math.min(x, y, W - 1 - x, H - 1 - y); if (e < 3 && fbm(x * 0.35, y * 0.35, seed + 4) < 0.3) S.set(x, y, RAMP.walnut, 3); }
        S.bevel(null, { lit: 2, dark: -2 });
        if (H > 12) for (let x = 3; x < W - 3; x++) { S.set(x, 2, RAMP.gold, x % 4 ? 4 : 3); S.set(x, H - 3, RAMP.gold, x % 4 ? 2 : 3); }
      });
      face = mesh(slab(fw, fh, fd, { shape: 'notch', cut: 4, bevel: 1.2 }), [matte(t), sideMat('walnut')], B, { ink: 0.9, inkColor: 0x2a060c });
    } else if (style === 'iron') {
      backBoard(p, w, h, bd, 'tar', seed, false);
      const t = surfTex(fw, fh, (S, W, H) => { iron(S, 0, 0, W, H, { seed, rust: 0.6, base: 3 }); S.bevel(null, { lit: 2, dark: -2 }); for (const x of [2, W - 4]) for (const y of [2, H - 4]) rivet(S, x, y, RAMP.iron); });
      face = mesh(slab(fw, fh, fd, { shape: 'chamfer', cut: 4, bevel: 1.2 }), [matte(t), sideMat('iron')], B, { ink: 0.9, inkColor: INKC.iron });
    } else if (style === 'leather') {
      const t = surfTex(w, h, (S, W, H) => { leather(S, 0, 0, W, H, { seed, stitch: small ? 2 : 3 }); if (W > 30) { rivet(S, 3, Math.round(H / 2) - 1); rivet(S, W - 6, Math.round(H / 2) - 1); } });
      mesh(slab(w, h, bd, { shape: 'chamfer', cut: 5, bevel: 2.4 }), [matte(t), sideMat('leather')], B, { ink: 1.1, inkColor: INKC.leather });
    } else { // black: a tarred board, bone-painted letters
      backBoard(p, w, h, bd + 2, 'tar', seed, true);
    }
    if (face) face.position.z = fz;
    hangers(p, [[-Math.min(w * 0.32, 52), h / 2 - 3], [Math.min(w * 0.32, 52), h / 2 - 3]], face ? fz : 0);
  };
}

// ---------------------------------------------------------------- SLIP (paper buttons, choices)
export function slip(o: { ramp?: Ramp; seed?: number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, seed = o.seed ?? seedOf(p.el.textContent || 'slip');
    const t = surfTex(w, h, (S, W, H) => { parchment(S, 0, 0, W, H, { seed, torn: 2, tone: 4, ramp: o.ramp || RAMP.parch }); S.inkEdge('#4a2a16'); });
    const m = matte(t, { side: THREE.DoubleSide, alphaTest: 0.5 }); m.userData.noPixel = true;
    p.body.add(new THREE.Mesh(sheet(w, h, { curl: 2, sag: 1.2, segX: 10, segY: 4, seed }), m));
    tack(p.body, -w / 2 + 12, h / 2 - 11, 3, 0.9);
  };
}

// ---------------------------------------------------------------- BOARD (panels)
export type BoardSkin = 'wood' | 'oak' | 'parch' | 'leather' | 'stone' | 'blueprint' | 'dark' | 'glass';
const FRAME_PX = 20;
/** a mitred frame of rails painted around a plank field (frame f texels wide) */
function framedPlanks(S: Surf, W: number, H: number, field: Ramp, rail: Ramp, seed: number, f: number) {
  planks(S, 0, 0, W, H, field, { seed, board: 24, vertical: true, nails: false, base: Math.max(1, Math.floor((field.length - 1) / 2) - 1) });
  const inFrame = (x: number, y: number) => x < f || y < f || x >= W - f || y >= H - f;
  // rails: horizontal grain top/bottom, vertical left/right, mitred at the corners
  const horiz = (x: number, y: number) => { const dx = Math.min(x, W - 1 - x), dy = Math.min(y, H - 1 - y); return dy <= dx; };
  wood(S, 0, 0, W, H, rail, { seed: seed + 7, knots: 2, quiet: true, mask: (x, y) => inFrame(x, y) && horiz(x, y), wear: 1 });
  wood(S, 0, 0, W, H, rail, { seed: seed + 9, knots: 2, quiet: true, vertical: true, mask: (x, y) => inFrame(x, y) && !horiz(x, y), wear: 1 });
  // mitre seams
  for (let k = 0; k < f; k++) for (const [x, y] of [[k, k], [W - 1 - k, k], [k, H - 1 - k], [W - 1 - k, H - 1 - k]]) S.setT(x, y, 1);
  // rail bevels: lit outer top/left, shaded inner edge; the frame casts a shadow onto the field (top / left)
  S.bevel((x, y) => inFrame(x, y), { lit: 2, dark: -2 });
  for (let x = f; x < W - f; x++) { S.shift(x, f, -2); S.shift(x, f + 1, -1); }
  for (let y = f; y < H - f; y++) { S.shift(f, y, -2); S.shift(f + 1, y, -1); }
  for (let x = f; x < W - f; x++) S.shift(x, H - f - 1, 1);
  for (let y = f; y < H - f; y++) S.shift(W - f - 1, y, 1);
  for (const [x, y] of [[3, 3], [W - 6, 3], [3, H - 6], [W - 6, H - 6]]) nail(S, x, y);
  for (let i = 1; i < 4; i++) { nail(S, Math.round((W * i) / 4), Math.round(f / 2) - 1); nail(S, Math.round((W * i) / 4), H - Math.round(f / 2) - 2); }
}
/** an L-shaped brass corner bracket with three screws (corner: 0 tl, 1 tr, 2 br, 3 bl) */
function bracket(parent: THREE.Object3D, x: number, y: number, z: number, corner: number, s = 30, seed = 1) {
  const a = s / 2, b = s * 0.18; const L: [number, number][] = [[-a, a], [a, a], [a, a - b * 2], [-a + b * 2, a - b * 2], [-a + b * 2, -a], [-a, -a]];
  const t = surfTex(s, s, (S, W, H) => { brass(S, 0, 0, W, H, { seed, patina: 0.6 }); screw(S, 2, 2, RAMP.brass, 0); screw(S, W - 6, 2, RAMP.brass, 1); screw(S, 2, H - 6, RAMP.brass, 1); });
  const m = mesh(slabPoly('bracket', L, s, s, 3, 1), [matte(t), sideMat('brass')], parent, { ink: 0.9, inkColor: INKC.brass });
  m.rotation.z = -corner * Math.PI / 2; m.position.set(x, y, z); return m;
}
export function board(skin: BoardSkin, o: { brackets?: boolean; seed?: number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, seed = o.seed ?? (seedOf(skin) + Math.round(w + h)); const B = p.body; const d = 14;
    const f = Math.round(FRAME_PX / TEXEL);
    let front = d / 2;
    if (skin === 'wood' || skin === 'oak' || skin === 'dark') {
      const field = skin === 'wood' ? RAMP.walnut : skin === 'oak' ? RAMP.oak : RAMP.tar, railR = skin === 'oak' ? RAMP.walnut : skin === 'dark' ? RAMP.walnut : RAMP.oak;
      const t = surfTex(w, h, (S, W, H) => framedPlanks(S, W, H, field, railR, seed, f));
      mesh(slab(w, h, d, { shape: 'chamfer', cut: 6, bevel: 3 }), [matte(t), sideMat(skin === 'oak' ? 'walnut' : 'oak')], B, { ink: 1.5, inkColor: INKC.wood });
    } else if (skin === 'leather') {
      const t = surfTex(w, h, (S, W, H) => { leather(S, 0, 0, W, H, { seed, ramp: RAMP.leather, stitch: 4 }); leather(S, f, f, W - 2 * f, H - 2 * f, { seed: seed + 1, ramp: RAMP.leatherDark, stitch: 3 }); });
      mesh(slab(w, h, 10, { shape: 'chamfer', cut: 8, bevel: 3 }), [matte(t), sideMat('leather')], B, { ink: 1.4, inkColor: INKC.leather }); front = 5;
    } else if (skin === 'stone') {
      const t = surfTex(w, h, (S, W, H) => { slate(S, 0, 0, W, H, { seed }); S.bevel(null, { lit: 2, dark: -2 }); groove(S, 0, 0, W, H, f - 3, { cut: 4, deep: 0, lip: 5 }); });
      mesh(slab(w, h, 16, { shape: 'oct', cut: 10, bevel: 3 }), [matte(t), sideMat('slate')], B, { ink: 1.5, inkColor: INKC.slate }); front = 8;
    } else if (skin === 'glass') { // sailcloth lashed to a spar frame
      const t = surfTex(w, h, (S, W, H) => { sailcloth(S, 0, 0, W, H, { seed, hem: 4 }); for (const [x, y] of [[3, 3], [W - 7, 3], [3, H - 7], [W - 7, H - 7]]) { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const e = i === 0 || j === 0 || i === 3 || j === 3; S.set(x + i, y + j, RAMP.brass, e ? (i + j < 3 ? 5 : 2) : 0); } } });
      const m = matte(t, { side: THREE.DoubleSide }); B.add(new THREE.Mesh(sheet(w, h, { curl: 3, sag: 4, segX: 18, segY: 12, seed }), m)); front = 4;
    } else { // parch / blueprint: a big sheet pinned with four brass tacks
      const blue = skin === 'blueprint';
      const t = surfTex(w, h, (S, W, H) => {
        if (blue) {
          const inM = parchment(S, 0, 0, W, H, { seed, torn: 1, tone: 4, ramp: RAMP.blue, age: 0.5 });
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!inM(x, y)) continue; if (x % 16 === 0 || y % 16 === 0) S.shift(x, y, 1); if ((x % 64 === 0 || y % 64 === 0) && hash2(x, y, seed) > 0.2) S.shift(x, y, 1); }
          S.inkEdge('#0c1a30');
        } else { parchment(S, 0, 0, W, H, { seed, torn: 3, tone: 4, age: 1.5, crease: true }); S.inkEdge('#4a2a16'); }
      });
      const m = matte(t, { side: THREE.DoubleSide, alphaTest: 0.5 }); B.add(new THREE.Mesh(sheet(w, h, { curl: 5, sag: 3, segX: 20, segY: 14, seed }), m));
      for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) tack(B, x * (w / 2 - 14), y * (h / 2 - 14), 4, 1.1);
      front = 3;
    }
    if (o.brackets !== false && (skin === 'wood' || skin === 'oak' || skin === 'dark' || skin === 'leather' || skin === 'stone')) {
      const s = Math.min(34, Math.max(22, Math.min(w, h) * 0.12)), k = s / 2 - 6;
      [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([sx, sy], i) => bracket(B, sx * (w / 2 - k), sy * (h / 2 - k), front + 1.5, i, s, seed + i));
    }
  };
}

// ---------------------------------------------------------------- NAMEPLATE (titles)
export function nameplate(kind: 'brass' | 'plank' | 'gold' = 'brass', o: { seed?: number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, seed = o.seed ?? seedOf(p.el.textContent || kind); const B = p.body;
    if (kind === 'plank') {
      const t = surfTex(w, h, (S, W, H) => { wood(S, 0, 0, W, H, RAMP.oak, { seed, base: 4, knots: 1, quiet: true, wear: 1.5 }); S.bevel(null, { lit: 2, dark: -2 }); nail(S, 3, Math.round(H / 2) - 1); nail(S, W - 6, Math.round(H / 2) - 1); });
      mesh(slab(w, h, 8, { shape: 'plank', cut: 6, bevel: 2, seed }), [matte(t), sideMat('oak')], B, { ink: 1.1, inkColor: INKC.oak });
    } else {
      const ramp = kind === 'gold' ? RAMP.gold : RAMP.brass;
      const t = surfTex(w, h, (S, W, H) => { brass(S, 0, 0, W, H, { seed, ramp, patina: 0.15 }); S.bevel(null, { lit: 2, dark: -2 }); groove(S, 0, 0, W, H, 2, { cut: 3, deep: 1, lip: 5 }); screw(S, 4, Math.round(H / 2) - 2, RAMP.brass, 0); screw(S, W - 8, Math.round(H / 2) - 2, RAMP.brass, 1); });
      mesh(slab(w, h, 5, { shape: 'notch', cut: 5, bevel: 1.5 }), [matte(t, { k: 1.03 }), sideMat('brass')], B, { ink: 1, inkColor: INKC.brass });
    }
    hangers(p, [[-Math.min(w * 0.3, 60), h / 2 - 3], [Math.min(w * 0.3, 60), h / 2 - 3]], 2);
  };
}

// ---------------------------------------------------------------- TAG (toasts)
export type TagKind = 'manila' | 'parch' | 'leather' | 'slate' | 'poster' | 'red';
export function tag(kind: TagKind = 'manila', o: { seed?: number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, seed = o.seed ?? seedOf(p.el.textContent || kind); const B = p.body; const gx = 9; // grommet, texels from the left
    const t = surfTex(w, h, (S, W, H) => {
      const cy = Math.round(H / 2);
      if (kind === 'leather') leather(S, 0, 0, W, H, { seed, ramp: RAMP.leatherDark, stitch: 2 });
      else if (kind === 'slate') { slate(S, 0, 0, W, H, { seed }); S.bevel(null, { lit: 1, dark: -1 }); }
      else if (kind === 'red') { parchment(S, 0, 0, W, H, { seed, torn: 0, tone: 4, ramp: RAMP.manila }); for (let y = 0; y < H; y++) for (let x = W - 6; x < W; x++) S.set(x, y, RAMP.lacquer, 3 + (y % 3 === 0 ? -1 : 0)); }
      else parchment(S, 0, 0, W, H, { seed, torn: 0, tone: 4, ramp: kind === 'manila' ? RAMP.manila : kind === 'poster' ? RAMP.manila : RAMP.parch, age: kind === 'poster' ? 2 : 1 });
      // reinforcing patch + brass grommet
      for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const d = Math.hypot(x, y); const X = gx + x, Y = cy + y; if (d <= 5.2 && S.has(X, Y) && kind !== 'leather' && kind !== 'slate') S.shift(X, Y, d > 4.4 ? -1 : 0); if (d <= 3.4 && d > 1.6) S.set(X, Y, RAMP.brass, (x + y < 0 ? 5 : 2) - (d > 2.8 ? 1 : 0)); if (d <= 1.6) S.erase(X, Y); }
      S.bevel(null, { lit: 1, dark: -1 });
    });
    const m = matte(t, { alphaTest: 0.5 });
    mesh(slab(w, h, 2, { shape: 'tag', cut: 5, bevel: 0.6 }), [m, sideMat(kind === 'leather' ? 'leather' : kind === 'slate' ? 'slate' : 'paper')], B, { ink: 1, inkColor: kind === 'slate' ? INKC.slate : kind === 'leather' ? INKC.leather : INKC.paper });
    // twine from the grommet up to the nail
    const hang = p.o.hang ?? 20; const gX = -w / 2 + gx * TEXEL, top = new THREE.Vector3(p.hx, h / 2 + hang, 3);
    const tw1 = rope([new THREE.Vector3(gX - 2, 1, 1.6), new THREE.Vector3(gX - 3, h * 0.25, 3), top], 1.1, 'twine'); B.add(tw1);
    const tw2 = rope([new THREE.Vector3(gX + 2, 1, -0.4), new THREE.Vector3(gX + 2.5, h * 0.25, 2), top], 1.1, 'twine'); B.add(tw2);
    nailHead(p.fixed, p.hx, h / 2 + hang, 4, 0.9);
  };
}

// ---------------------------------------------------------------- FRAME (portraits)
export function frame(o: { ramp?: Ramp; border?: number; seed?: number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, b = o.border ?? 20, seed = o.seed ?? 31; const f = Math.round(b / TEXEL); const R = o.ramp || RAMP.oak;
    const t = surfTex(w, h, (S, W, H) => {
      const horiz = (x: number, y: number) => Math.min(y, H - 1 - y) <= Math.min(x, W - 1 - x);
      const inF = (x: number, y: number) => x < f || y < f || x >= W - f || y >= H - f;
      wood(S, 0, 0, W, H, R, { seed, mask: (x, y) => inF(x, y) && horiz(x, y), quiet: true, wear: 1 });
      wood(S, 0, 0, W, H, R, { seed: seed + 2, vertical: true, mask: (x, y) => inF(x, y) && !horiz(x, y), quiet: true, wear: 1 });
      for (let k = 0; k < f; k++) for (const [x, y] of [[k, k], [W - 1 - k, k], [k, H - 1 - k], [W - 1 - k, H - 1 - k]]) S.setT(x, y, 1);
      S.bevel(null, { lit: 2, dark: -2 }); // outer
      // an inner moulding: a lit bead then a dark rebate
      for (let x = f - 2; x <= W - f + 1; x++) { S.setT(x, f - 2, R.length - 2); S.setT(x, H - f + 1, 1); }
      for (let y = f - 2; y <= H - f + 1; y++) { S.setT(f - 2, y, R.length - 2); S.setT(W - f + 1, y, 1); }
      for (let y = f; y < H - f; y++) for (let x = f; x < W - f; x++) S.erase(x, y);
    });
    const m = matte(t, { alphaTest: 0.5 });
    mesh(slab(w, h, 10, { shape: 'chamfer', cut: 3, bevel: 2.5 }), [m, sideMat('oak')], p.body, { ink: 1.2, inkColor: INKC.oak });
  };
}

// ---------------------------------------------------------------- LOGBOOK (pause) + DESK
/** the open log: leather boards, two page blocks under the DOM pages (.bk-page l / r), a silk ribbon */
export function logbook(o: { pages?: [Element | null, Element | null] } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, B = p.body; const seed = 77;
    const L = rel(p, o.pages?.[0] ?? null), R = rel(p, o.pages?.[1] ?? null);
    // covers: one stitched leather board behind each half, brass corners
    const ct = surfTex(w / 2, h, (S, W, H) => { leather(S, 0, 0, W, H, { seed, ramp: RAMP.leatherDark, stitch: 4 }); for (const [x, y] of [[0, 0], [W - 9, 0], [0, H - 9], [W - 9, H - 9]]) brass(S, x, y, 9, 9, { seed: x + y, patina: 0.8, mask: (X, Y) => { const u = X - x, v = Y - y; const cx = x ? 8 - u : u, cy = y ? 8 - v : v; return cx + cy < 9; } }); });
    for (const s of [-1, 1]) { const c = mesh(slab(w / 2 + 2, h, 8, { shape: 'chamfer', cut: 6, bevel: 2.5 }), [matte(ct), sideMat('leather')], B, { ink: 1.5, inkColor: INKC.leather }); c.position.set(s * (w / 4), 0, -6); c.rotation.y = s * 0.035; }
    // page blocks: thick stacks of paper with the page edges showing on their sides
    const pg = (r: ReturnType<typeof rel>, s: number) => {
      if (!r) return; const pw = r.w + 8, ph = r.h + 8; const t = surfTex(pw, ph, (S, W, H) => {
        parchment(S, 0, 0, W, H, { seed: seed + s * 5, torn: 0, tone: 5, age: 1 });
        // gutter shade on the inner edge, toned outer edge
        for (let y = 0; y < H; y++) for (let k = 0; k < 8; k++) { const x = s < 0 ? W - 1 - k : k; S.shift(x, y, k < 2 ? -2 : k < 5 ? -1 : 0); }
      });
      const m = mesh(slab(pw, ph, 10, { shape: 'chamfer', cut: 3, bevel: 1.5 }), [matte(t), sideMat('paper')], B, { ink: 1, inkColor: INKC.paper });
      m.position.set(r.x, r.y, 2); m.rotation.y = s * 0.035;
    };
    pg(L, -1); pg(R, 1);
    // ribbon bookmark: a silk strip down the right page's gutter margin, hanging past the bottom edge
    const RH = Math.round(h + 14); const rt = surfTex(14, RH, (S, W, H) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) S.set(x, y, RAMP.cloth, 3 + (x === 1 ? 1 : x === W - 2 ? -1 : 0) + (y % 7 === 0 ? -1 : 0)); for (let x = 0; x < W; x++) { const v = Math.abs(x - W / 2) * 0.8; for (let y = H - 4 + Math.round(v); y < H; y++) S.erase(x, y); } });
    const rib = mesh(slab(14, RH, 1, { shape: 'rect', cut: 0, bevel: 0.3 }), [matte(rt, { alphaTest: 0.5 }), sideMat('lacquer')], B, { ink: 0.7, inkColor: 0x2a060c });
    rib.position.set(R ? R.x - R.w / 2 + 22 : 22, -21, 8.5); rib.rotation.z = 0.006; // in the gutter margin, hanging past the bottom edge
  };
}
/** a chart table of walnut planks under the log (full-screen element; built once per size) */
export function desk(): Builder {
  return (p) => {
    const w = p.w, h = p.h; const t = surfTex(w, h, (S, W, H) => {
      planks(S, 0, 0, W, H, RAMP.walnut, { seed: 5, board: 46, vertical: false, nails: true, base: 3 });
      // lamp pool: warm centre, the table falls off into the dark at its edges
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot((x - W * 0.5) / (W * 0.62), (y - H * 0.46) / (H * 0.7)); if (d > 0.72) S.shift(x, y, -1); if (d > 0.95) S.shift(x, y, -1); if (d > 1.15) S.shift(x, y, -1); }
      // a few chart-table stains and knife scars
      for (let i = 0; i < 14; i++) { const x0 = (hash2(i, 1, 9) * W) | 0, y0 = (hash2(i, 2, 9) * H) | 0, len = 6 + ((hash2(i, 3, 9) * 20) | 0); for (let k = 0; k < len; k++) S.shift(x0 + k, y0 + ((k * hash2(i, 4, 9)) | 0), -1); }
    });
    const m = matte(t); const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); g.userData.ownGeo = true; g.position.z = -20; p.body.add(g);
  };
}

// ---------------------------------------------------------------- TALK BOARD (dialogue)
/** a tarred plank board with a parchment sheet nailed over the page area (page() = the DOM page element) */
export function talkBoard(page: () => Element | null): Builder {
  return (p) => {
    board('dark', { brackets: true, seed: 41 })(p);
    const r = rel(p, page()); if (!r) return;
    const w = r.w - 6, h = r.h - 6, seed = 43;
    const t = surfTex(w, h, (S, W, H) => { parchment(S, 0, 0, W, H, { seed, torn: 2, tone: 5, age: 1.2, crease: true }); S.inkEdge('#4a2a16'); });
    const m = matte(t, { side: THREE.DoubleSide, alphaTest: 0.5 }); const sh = new THREE.Mesh(sheet(w, h, { curl: 3, sag: 2, segX: 24, segY: 6, seed }), m);
    sh.position.set(r.x, r.y, 9); p.body.add(sh);
    for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) nailHead(p.body, r.x + x * (w / 2 - 10), r.y + y * (h / 2 - 10), 11, 1.1);
  };
}

// ---------------------------------------------------------------- RAIL (slider) / LATCH (toggle)
/** slider: a tarred batten with a sunk brass track, a gold inlay up to the value and a forged brass rider (get() = 0..1) */
export function rail(get: () => number): Builder {
  return (p) => {
    const w = p.w, h = p.h, B = p.body; const bh = Math.min(h, 16), rw = 14, rh = Math.min(h + 4, 30);
    const t = surfTex(w, bh, (S, W, H) => {
      wood(S, 0, 0, W, H, RAMP.tar, { seed: 41, quiet: true, wear: 1 }); S.bevel(null, { lit: 2, dark: -2 });
      const y = Math.round(H / 2) - 1; for (let x = 2; x < W - 2; x++) { S.set(x, y, RAMP.iron, 0); S.set(x, y + 1, RAMP.brass, 1); S.set(x, y + 2, RAMP.brass, 4); }
      for (let i = 0; i <= 10; i++) { const x = Math.min(W - 3, 2 + Math.round(((W - 5) * i) / 10)); S.set(x, 1, RAMP.brass, i % 5 ? 3 : 5); S.set(x, 2, RAMP.brass, i % 5 ? 1 : 3); if (i % 5 === 0) S.set(x, 3, RAMP.brass, 1); }
      nail(S, 1, H - 4); nail(S, W - 4, H - 4);
    });
    mesh(slab(w, bh, 5, { shape: 'plank', cut: 3, bevel: 1.2, seed: 41 }), [matte(t), sideMat('tar')], B, { ink: 1, inkColor: INKC.tar });
    const inlay = mesh(slab(w - 8, 3, 1.6, { shape: 'rect', bevel: 0.4 }), [plainMat('gold', { tone: 4 }), plainMat('gold', { tone: 2 })], B, { ink: 0.5, inkColor: INKC.brass });
    const rt = surfTex(rw, rh, (S, W, H) => { brass(S, 0, 0, W, H, { seed: 43, patina: 0.1 }); S.bevel(null, { lit: 2, dark: -2 }); const cx = Math.round(W / 2) - 1; for (let y = 3; y < H - 3; y++) { S.set(cx, y, RAMP.brass, 0); S.set(cx + 1, y, RAMP.brass, 5); } });
    const rider = mesh(slab(rw, rh, 7, { shape: 'notch', cut: 3, bevel: 1.2 }), [matte(rt, { k: 1.03 }), sideMat('brass')], B, { ink: 0.9, inkColor: INKC.brass });
    const span = w - rw, sp = new Spring(get(), 26, 0.6); let last = NaN;
    const place = () => { const v = Math.max(0, Math.min(1, sp.x)); rider.position.set(-w / 2 + rw / 2 + v * span, 0, 5); const L = rw / 2 - 4 + v * span; inlay.scale.x = Math.max(0.001, L / Math.max(1, w - 8)); inlay.position.set(-w / 2 + 4 + L / 2, 0, 2.8); };
    place();
    p.onFrame = (dt) => { sp.target = get(); if (sp.rest && sp.x === last) return false; sp.update(Math.min(dt, 1 / 30)); if (sp.rest) sp.snap(); last = sp.x; place(); return true; };
  };
}
/** toggle: an iron hasp plate; the brass bolt shoots through a staple when on (get() = on) */
export function latch(get: () => boolean): Builder {
  return (p) => {
    const w = p.w, h = p.h, B = p.body;
    const t = surfTex(w, h, (S, W, H) => { iron(S, 0, 0, W, H, { seed: 47, rust: 0.7, base: 2 }); S.bevel(null, { lit: 2, dark: -2 }); rivet(S, 1, 1, RAMP.iron); rivet(S, 1, H - 3, RAMP.iron); });
    mesh(slab(w, h, 4, { shape: 'chamfer', cut: 3, bevel: 1 }), [matte(t), sideMat('iron')], B, { ink: 0.9, inkColor: INKC.iron });
    const st = surfTex(6, h * 0.6, (S, W, H) => { brass(S, 0, 0, W, H, { seed: 48, patina: 0.3 }); S.bevel(null, { lit: 2, dark: -2 }); });
    const staple = mesh(slab(6, Math.round(h * 0.6), 9, { shape: 'rect', bevel: 1 }), [matte(st), sideMat('brass')], B, { ink: 0.7, inkColor: INKC.brass }); staple.position.set(w / 2 - 6, 0, 4);
    const bt = surfTex(w * 0.7, 6, (S, W, H) => { brass(S, 0, 0, W, H, { seed: 49, patina: 0.15 }); S.bevel(null, { lit: 2, dark: -2 }); });
    const bolt = mesh(slab(Math.round(w * 0.7), 6, 5, { shape: 'rect', bevel: 1.2 }), [matte(bt, { k: 1.04 }), sideMat('brass')], B, { ink: 0.7, inkColor: INKC.brass });
    nailHead(bolt, -w * 0.16, 0, 2.5, 1.1, 'brass');
    const sp = new Spring(get() ? 1 : 0, 30, 0.42); let last = NaN;
    const place = () => { bolt.position.set(-w * 0.2 + sp.x * w * 0.28, 0, 4.5); };
    place();
    p.onFrame = (dt) => { sp.target = get() ? 1 : 0; if (sp.rest && sp.x === last) return false; sp.update(Math.min(dt, 1 / 30)); if (sp.rest) sp.snap(); last = sp.x; place(); return true; };
  };
}

/** scroll end: the rolled-up sheet (paper ends inset by `inset` px) on a turned oak rod with brass bead-and-cove finials
 *  past both ends (pad l/r >= 30); spin() (px of paper travelled) turns the roll */
export function roller(o: { seed?: number; inset?: number; spin?: () => number } = {}): Builder {
  return (p) => {
    const w = p.w, h = p.h, B = p.body, seed = o.seed ?? 77; const r = Math.round(h * 0.42), L = Math.round(w), PL = Math.max(10, L - 2 * (o.inset ?? 24));
    const axle = new THREE.Group(); B.add(axle);
    const t = surfTex(96, 2 * r, (S, W, H) => { parchment(S, 0, 0, W, H, { seed, torn: 0, tone: 4 }); for (let y = 0; y < H; y++) { S.shift(Math.round(W * 0.31), y, -2); S.shift(Math.round(W * 0.31) + 1, y, -1); } });
    const roll = mesh(turned([[0.01, -PL / 2], [r * 0.84, -PL / 2], [r, -PL / 2 + 3], [r * 0.97, 0], [r, PL / 2 - 3], [r * 0.84, PL / 2], [0.01, PL / 2]], 18, { smooth: false }), matte(t), axle, { ink: 1, inkColor: INKC.paper });
    const rod = mesh(turned([[r * 0.55, -L / 2], [r * 0.62, -L / 2 + 4], [r * 0.6, 0], [r * 0.62, L / 2 - 4], [r * 0.55, L / 2]], 12, { sub: 2 }), plainMat('oak', { stripe: true }), axle, { ink: 0.8, inkColor: INKC.oak });
    const fin = turned([[0, 0], [3.4, 0], [4.2, 3], [6.6, 5], [6.6, 7], [4.4, 9], [5.4, 13], [9, 17], [10.4, 21], [9.4, 24], [6, 26.5], [2.6, 28.4], [0, 29]], 14);
    const k = Math.min(1, h / 30) * 0.86;
    for (const sd of [-1, 1]) { const f = mesh(fin, plainMat('brass', { tone: 3, stripe: true }), axle, { ink: 0.8, inkColor: INKC.brass }); f.rotation.x = sd > 0 ? 0 : Math.PI; f.position.set(0, sd * (L / 2 - 2), 0); f.scale.setScalar(k); }
    void roll; void rod;
    axle.rotation.order = 'ZYX'; axle.rotation.z = Math.PI / 2; // lies along x; spins about its own axis
    if (o.spin) { let last = NaN; p.onFrame = () => { const v = o.spin!(); if (v === last) return false; last = v; axle.rotation.y = v / Math.max(4, r); return true; }; }
  };
}
