// HUD OBJECTS (crafted, live): a shelf of corked rum bottles whose liquid drains and sloshes (stat bars), a tide-glass
// tube for small bars, a leather coin pouch that coins drop into (gold), a sawn plank tag for the other resources, and an
// oak-framed crew portrait with an upright tide-glass vial for its health. Liquid levels are clipping planes on lathed
// liquid inside lathed glass; the surface tilts on a spring when the level changes.
import * as THREE from 'three';
import { RAMP, TEXEL, Surf, pxTex, wood, leather, nail, hash2, type Ramp } from './surf';
import { slab, turned, rope, matte, sideMat, plainMat, mesh, inkHull, INKC } from './geo';
import { Spring, type Prop, type Builder } from './stage';
import { surfTex, seedOf, tw } from './things';

// ---------------------------------------------------------------- glass + liquid
const glassMats = new Map<string, THREE.MeshLambertMaterial>();
/** tinted glass: translucent, a painted pixel highlight band on the upper-left (matte, never glossy) */
function glassMat(tint: Ramp = RAMP.glass) {
  const key = tint[0]; let m = glassMats.get(key); if (m) return m;
  const S = new Surf(32, 32); S.rect(0, 0, 32, 32, tint, (x, y) => 3 + (x >= 26 && x <= 28 ? 3 : x === 25 || x === 29 ? 2 : 0) - (x >= 10 && x <= 16 ? 1 : 0) - (y % 9 === 0 ? 1 : 0));
  const t = pxTex(S.toCanvas(undefined, 2), { repeat: true });
  m = matte(t, { transparent: true, opacity: 0.52 }); m.depthWrite = false; m.userData.own = false; m.userData.noStyle = true; glassMats.set(key, m); return m;
}
function liquidMat(ramp: Ramp) {
  const S = new Surf(8, 16); S.rect(0, 0, 8, 16, ramp, (x, y) => 4 + (x === 6 ? 1 : 0) - (y < 3 ? 1 : 0) - (hash2(x, y, 3) > 0.85 ? 1 : 0));
  const m = matte(pxTex(S.toCanvas(undefined, 2), { repeat: true }), { side: THREE.DoubleSide }); m.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)]; m.userData.noStyle = true; return m;
}
/** an upright lathed bottle at (x, yBottom): glass, liquid (clip-plane level), cork. Returns its handles. */
export interface Bottle { g: THREE.Group; liquid: THREE.Mesh; lo: number; hi: number; fill: number; slosh: Spring }
const P0 = new THREE.Vector3(), N0 = new THREE.Vector3();
function bottle(parent: THREE.Object3D, x: number, y: number, z: number, H: number, R: number, liquid: Ramp, shape: 'rum' | 'vial' = 'rum'): Bottle {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  const prof: [number, number][] = shape === 'rum'
    ? [[0, 0], [R * 0.86, 0], [R, H * 0.06], [R, H * 0.5], [R * 0.94, H * 0.58], [R * 0.56, H * 0.68], [R * 0.38, H * 0.74], [R * 0.36, H * 0.86], [R * 0.44, H * 0.88], [R * 0.4, H * 0.9], [0.01, H * 0.9]]
    : [[0, 0], [R * 0.8, 0], [R, H * 0.05], [R, H * 0.84], [R * 0.86, H * 0.88], [R * 0.9, H * 0.9], [0.01, H * 0.9]];
  const hi = shape === 'rum' ? H * 0.56 : H * 0.84, lo = H * 0.05;
  const inner: [number, number][] = shape === 'rum'
    ? [[0, lo * 0.6], [R * 0.78, lo * 0.7], [R * 0.84, H * 0.1], [R * 0.84, H * 0.5], [R * 0.7, H * 0.6], [0.01, H * 0.62]]
    : [[0, lo * 0.6], [R * 0.74, lo * 0.7], [R * 0.8, H * 0.1], [R * 0.8, H * 0.84], [0.01, H * 0.86]];
  const lm = liquidMat(liquid); const liq = new THREE.Mesh(turned(inner, 16, { smooth: false }), lm); liq.renderOrder = 1; g.add(liq);
  const gl = new THREE.Mesh(turned(prof, 18, { smooth: shape === 'rum' }), glassMat(shape === 'rum' ? RAMP.glass : RAMP.sea)); gl.renderOrder = 2; g.add(gl);
  inkHull(gl, 0.9, INKC.glass);
  const ck = new THREE.Mesh(turned([[0, 0], [R * 0.36, 0], [R * 0.42, H * 0.1], [R * 0.32, H * 0.12], [0.01, H * 0.12]], 10, { smooth: false }), plainMat('oak', { tone: 5 }));
  ck.position.y = H * 0.86; g.add(ck); inkHull(ck, 0.7, INKC.oak);
  return { g, liquid: liq, lo, hi, fill: 1, slosh: new Spring(0, 9, 0.18) };
}
/** set the clipping plane of a bottle's liquid from its fill + slosh angle (world space; call in beforeRender) */
function level(b: Bottle) {
  const y = b.lo + (b.hi - b.lo) * Math.max(0, Math.min(1, b.fill)); const a = b.slosh.x;
  b.g.localToWorld(P0.set(0, y, 0)); N0.set(Math.sin(a), -Math.cos(a), 0).transformDirection(b.g.matrixWorld);
  const pl = ((b.liquid.material as THREE.Material).clippingPlanes as THREE.Plane[])[0]; pl.normal.copy(N0); pl.constant = -N0.dot(P0);
  b.liquid.visible = b.fill > 0.005;
}

// ---------------------------------------------------------------- STAT SHELF (bars)
export type ShelfKind = 'hp' | 'stamina' | 'energy' | 'xp' | 'hull' | 'enemy';
const LIQ: Record<ShelfKind, Ramp> = { hp: RAMP.rum, hull: RAMP.sea, enemy: RAMP.wax, stamina: RAMP.glass, energy: RAMP.gold, xp: RAMP.teal };
export interface Shelf { bottles: Bottle[]; set(frac: number): void }
/** bars: a tarred shelf board with N corked bottles standing on its lip; returns the builder and a live handle */
export function statShelf(kind: ShelfKind, count: () => number): { build: Builder; shelf: Shelf } {
  const shelf: Shelf = { bottles: [], set: () => {} }; let frac = 1;
  shelf.set = (f) => { const prev = frac; frac = f; const N = shelf.bottles.length; shelf.bottles.forEach((b, i) => { const nf = Math.max(0, Math.min(1, f * N - i)); if (Math.abs(nf - b.fill) > 0.001) { b.slosh.kick((prev > f ? 1 : -1) * (2 + Math.random())); b.fill = nf; } }); };
  const build: Builder = (p) => {
    const w = p.w, h = p.h, seed = seedOf(kind); const B = p.body;
    const t = surfTex(w, h, (S, W, H) => { wood(S, 0, 0, W, H, RAMP.tar, { seed, knots: 1, quiet: true, wear: 1 }); S.bevel(null, { lit: 2, dark: -2 }); nail(S, 2, Math.round(H / 2) - 1); nail(S, W - 5, Math.round(H / 2) - 1); });
    mesh(slab(w, h, 6, { shape: 'plank', cut: 4, bevel: 1.5, seed }), [matte(t), sideMat('tar')], B, { ink: 1, inkColor: INKC.tar });
    // the shelf lip the bottles stand on
    const lt = surfTex(w - 8, 6, (S, W, H) => { wood(S, 0, 0, W, H, RAMP.oak, { seed: seed + 2, quiet: true, knots: 0 }); S.bevel(null, { lit: 1, dark: -1 }); });
    const lip = mesh(slab(w - 8, 6, 16, { shape: 'chamfer', cut: 1.5, bevel: 1 }), [matte(lt), sideMat('oak')], B, { ink: 0.8, inkColor: INKC.oak });
    lip.position.set(0, -h / 2 + 3, 9);
    const N = Math.max(1, count()); const left = -w / 2 + 14, span = w - 28 - (p.el.querySelector('.bar-text') ? 46 : 0); const step = span / N;
    const Hb = Math.min(h * 1.35, step * 1.7), R = Math.min(step * 0.36, Hb * 0.25);
    shelf.bottles = [];
    for (let i = 0; i < N; i++) { const b = bottle(B, left + step * (i + 0.5), -h / 2 + 6, 9 + (i % 2) * 0.5, Hb, R, LIQ[kind]); shelf.bottles.push(b); }
    shelf.set(frac); for (const b of shelf.bottles) b.slosh.snap(0);
    p.onFrame = (dt) => { let mv = false; for (const b of shelf.bottles) { if (b.slosh.rest) continue; b.slosh.update(dt); mv = true; } return mv; };
    p.beforeRender = () => { for (const b of shelf.bottles) level(b); };
  };
  return { build, shelf };
}
/** small bars: one horizontal tide-glass tube in two brass clamps; the water runs left -> right */
export function tideTube(kind: ShelfKind): { build: Builder; set(f: number): void } {
  let frac = 1; let water: THREE.Mesh | null = null; let L = 1; const sl = new Spring(0, 10, 0.2);
  const build: Builder = (p) => {
    const w = p.w, h = p.h; const r = Math.max(4, h * 0.36); L = w - 10; const B = p.body;
    const tube = new THREE.Mesh(turned([[0.01, -L / 2], [r * 0.9, -L / 2], [r, -L / 2 + 2], [r, L / 2 - 2], [r * 0.9, L / 2], [0.01, L / 2]], 14, { smooth: false }), glassMat(RAMP.glass));
    tube.rotation.z = Math.PI / 2; tube.renderOrder = 2; B.add(tube); inkHull(tube, 0.8, INKC.glass);
    const lm = liquidMat(LIQ[kind]); lm.clippingPlanes = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0)];
    water = new THREE.Mesh(turned([[0.01, -L / 2 + 1], [r * 0.8, -L / 2 + 1], [r * 0.8, L / 2 - 1], [0.01, L / 2 - 1]], 12, { smooth: false }), lm); water.rotation.z = Math.PI / 2; water.renderOrder = 1; B.add(water);
    for (const s of [-1, 1]) { const c = mesh(slab(6, h + 2, r * 2 + 4, { shape: 'chamfer', cut: 1.5, bevel: 1 }), [plainMat('brass', { tone: 4 }), sideMat('brass')], B, { ink: 0.7, inkColor: INKC.brass }); c.position.x = s * (L / 2 - 3); }
    p.onFrame = (dt) => { if (sl.rest) return false; sl.update(dt); return true; };
    p.beforeRender = () => { if (!water) return; const x = -L / 2 + L * frac; water.localToWorld(P0.set(0, 0, 0)); const pl = ((water.material as THREE.Material).clippingPlanes as THREE.Plane[])[0]; const a = sl.x * 0.4; N0.set(-Math.cos(a), Math.sin(a), 0); pl.normal.copy(N0); P0.x += x; pl.constant = -N0.dot(P0); water.visible = frac > 0.003; };
  };
  return { build, set(f: number) { if (Math.abs(f - frac) > 0.001) sl.kick(f < frac ? 2 : -2); frac = f; } };
}

// ---------------------------------------------------------------- COIN POUCH (gold)
const COIN = () => turned([[0.01, -0.9], [4.2, -0.9], [4.6, -0.4], [4.6, 0.4], [4.2, 0.9], [0.01, 0.9]], 14, { smooth: false });
export interface Pouch { drop(n?: number): void }
export function coinPouch(): { build: Builder; pouch: Pouch } {
  const coins: { m: THREE.Mesh; y: number; v: number; x: number; spin: number; t: number }[] = []; let parent: THREE.Object3D | null = null; let top = 0; let prop: Prop | null = null; let squash: Spring | null = null;
  const pouch: Pouch = { drop(n = 1) { if (!parent) return; for (let i = 0; i < Math.min(5, n); i++) { const m = new THREE.Mesh(COIN(), plainMat('gold', { tone: 4 })); m.rotation.x = Math.PI / 2 + 0.5; inkHull(m, 0.6, INKC.brass); parent.add(m); coins.push({ m, y: top + 26 + i * 9, v: -40 - i * 10, x: (Math.random() - 0.5) * 6, spin: (Math.random() - 0.5) * 14, t: 0 }); } prop?.invalidate(); } };
  const build: Builder = (p) => {
    prop = p; const w = p.w, h = p.h; const R = Math.min(w, h) * 0.36; const B = p.body; coins.length = 0;
    const S = new Surf(48, 32); leather(S, 0, 0, 48, 32, { seed: 7, ramp: RAMP.leather, stitch: 0 }); for (let x = 0; x < 48; x++) { S.shift(x, 20, -2); if (x % 3 === 0) S.set(x, 21, RAMP.twine, 4); }
    const lm = matte(pxTex(S.toCanvas(undefined, 3)));
    const g = new THREE.Group(); g.position.set(0, -h / 2 + 2, 2); B.add(g); parent = g;
    const body = new THREE.Mesh(turned([[0.01, 0], [R * 0.62, R * 0.04], [R * 0.98, R * 0.42], [R * 1.02, R * 0.8], [R * 0.7, R * 1.18], [R * 0.36, R * 1.36], [R * 0.32, R * 1.46], [R * 0.56, R * 1.62], [R * 0.6, R * 1.74], [R * 0.3, R * 1.7], [0.01, R * 1.64]], 16), lm);
    body.scale.set(1, 1, 0.82); g.add(body); inkHull(body, 1, INKC.leather);
    // drawstring knotted at the neck, tails hanging
    const n = R * 1.42; const pts: THREE.Vector3[] = []; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * R * 0.36, n + Math.sin(a * 2) * 0.6, Math.sin(a) * R * 0.3)); }
    const cord = rope(pts, 1.1, 'twine'); g.add(cord);
    const tail = rope([new THREE.Vector3(R * 0.3, n, R * 0.28), new THREE.Vector3(R * 0.55, n - R * 0.3, R * 0.4), new THREE.Vector3(R * 0.5, n - R * 0.7, R * 0.42)], 1, 'twine'); g.add(tail);
    top = R * 1.7; squash = new Spring(0, 18, 0.3);
    p.onFrame = (dt) => {
      let mv = false;
      for (let i = coins.length - 1; i >= 0; i--) { const c = coins[i]; c.t += dt; c.v -= 520 * dt; c.y += c.v * dt; c.m.position.set(c.x, c.y, 0); c.m.rotation.y += c.spin * dt; mv = true; if (c.y < top * 0.9) { c.m.removeFromParent(); coins.splice(i, 1); squash!.kick(-28); } }
      if (!squash!.rest) { squash!.update(dt); mv = true; } const s = squash!.x * 0.01; g.scale.set(1 + s * 0.4, 1 - s, 1 + s * 0.4);
      return mv;
    };
  };
  return { build, pouch };
}

// ---------------------------------------------------------------- RESOURCE TAG (chips)
export function chipTag(kind: string): Builder {
  return (p) => {
    const w = p.w, h = p.h, seed = seedOf(kind);
    const ramp = kind === 'gold' ? RAMP.walnut : kind === 'bounty' ? RAMP.oak : RAMP.drift;
    const t = surfTex(w, h, (S, W, H) => { wood(S, 0, 0, W, H, ramp, { seed, base: kind === 'bounty' ? 4 : 3, knots: 1, quiet: true, wear: 1.5 }); S.bevel(null, { lit: 2, dark: -2 }); nail(S, W - 5, 2); nail(S, W - 5, H - 5); });
    mesh(slab(w, h, 6, { shape: 'plank', cut: 5, bevel: 1.5, seed }), [matte(t), sideMat('walnut')], p.body, { ink: 1, inkColor: INKC.wood });
  };
}

// ---------------------------------------------------------------- CREW FRAME (tokens)
/** a square oak portrait frame (never round) with an upright tide-glass vial for health on its right side */
export function crewFrame(): { build: Builder; set(f: number): void; select(on: boolean): void } {
  let frac = 1, sel = false; let vial: Bottle | null = null;
  const build: Builder = (p) => {
    const w = p.w, h = p.h, b = 12, f = Math.round(b / TEXEL); const R = sel ? RAMP.gold : RAMP.oak;
    const t = surfTex(w, h, (S, W, H) => {
      const horiz = (x: number, y: number) => Math.min(y, H - 1 - y) <= Math.min(x, W - 1 - x); const inF = (x: number, y: number) => x < f || y < f || x >= W - f || y >= H - f;
      wood(S, 0, 0, W, H, R, { seed: 3, quiet: true, mask: (x, y) => inF(x, y) && horiz(x, y), wear: 1 }); wood(S, 0, 0, W, H, R, { seed: 5, vertical: true, quiet: true, mask: (x, y) => inF(x, y) && !horiz(x, y), wear: 1 });
      S.bevel(null, { lit: 2, dark: -2 }); for (let y = f; y < H - f; y++) for (let x = f; x < W - f; x++) S.erase(x, y);
      for (const [x, y] of [[1, 1], [W - 4, 1], [1, H - 4], [W - 4, H - 4]]) nail(S, x, y);
    });
    mesh(slab(w, h, 8, { shape: 'chamfer', cut: 3, bevel: 2 }), [matte(t, { alphaTest: 0.5 }), sideMat(sel ? 'brass' : 'oak')], p.body, { ink: 1, inkColor: sel ? INKC.brass : INKC.oak });
    vial = bottle(p.body, w / 2 + 7, -h / 2 + 4, 4, h - 8, 5.5, RAMP.rum, 'vial'); vial.fill = frac;
    p.onFrame = (dt) => { if (!vial || vial.slosh.rest) return false; vial.slosh.update(dt); return true; };
    p.beforeRender = () => { if (vial) level(vial); };
  };
  return {
    build,
    set(f: number) { if (vial && Math.abs(f - frac) > 0.001) vial.slosh.kick(f < frac ? 3 : -2); frac = f; if (vial) vial.fill = f; },
    select(on: boolean) { sel = on; },
  };
}
export { tw };
