// CharLook (src/data/types.ts) -> a Limbo Phobia body: appearance (face, hair, beard, skin), outfit (garments from
// ./garments), proportions for the reshape pass, and the root scale that makes giants giant and Pim small.
import type { CharLook, RaceId } from '../data/types';
import type { Appearance, Outfit, HairStyle, LookPart } from './limbo/humanRig';
import type { Proportions } from './limbo/reshape';
import { lp, type Trims } from './garments';

export interface BodySpec {
  app: Appearance;
  outfit: Outfit;
  prop: Proportions;
  /** root scale (1 = a 1.75 m adult) */
  scale: number;
  race: RaceId;
  /** feminine proportions 0..1 */
  fem: number;
  hat: string;
  weapon: string;
  /** peg leg side, '' none */
  peg: '' | 'L' | 'R';
  eyepatch: boolean;
  seed: number;
}

export const hex = (s: string | undefined, d: number) => {
  if (!s) return d;
  const v = parseInt(s.replace('#', ''), 16);
  return Number.isFinite(v) ? v : d;
};
export function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const mix = (a: number, b: number, t: number) => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const HAIR: Record<string, HairStyle | string> = {
  none: 'bald', spiky: 'spiky', long: 'long', bun: 'topknot', mohawk: 'mohawk', braids: 'cornrows', wild: 'curly', slick: 'undercut',
  topknot: 'topknot', afro: 'afro', pony: 'ponytail', short: 'short', buzz: 'buzz', bob: 'bob', mullet: 'mullet', receding: 'receding',
};
const BEARD: Record<string, string> = {
  none: 'none', stubble: 'stubble', full: 'beard', long: 'beard', braided: 'beard', moustache: 'handlebar', goatee: 'goatee', mutton: 'chops',
  chops: 'chops', handlebar: 'handlebar', soul: 'soul_patch',
};
const EYES: Record<string, number> = { round: 2, sharp: 1, sleepy: 4, beady: 5, visor: 0, glow: 0, hooded: 3 };

/** Femininity of a look: `extra.fem` when given, else a guess from hair and frame (documented in README). */
export function femOf(look: CharLook): number {
  const x = look.extra || {};
  if (typeof x.fem === 'number') return clamp(x.fem, 0, 1);
  if (look.race === 'cogborn') return 0.3;
  const h = look.hair || '';
  const long = h === 'bun' || h === 'long' || h === 'pony' || h === 'braids';
  return long && !look.beard ? 0.8 : 0.15;
}

/** The root scale: life size up to a tall human, then giants grow more slowly than their number (2.5 -> ~3.6 m). */
export function scaleOf(look: CharLook) {
  const h = look.height || 1;
  return h <= 1.25 ? h : 1.25 + (h - 1.25) * 0.68;
}

export function bodySpec(look: CharLook): BodySpec {
  const x = look.extra || {};
  const seed = hashStr(JSON.stringify(look));
  const rnd = (k: number) => ((Math.imul(seed ^ (k * 0x9e3779b1), 2654435761) >>> 0) % 10000) / 10000;
  const race = look.race;
  const fem = femOf(look);
  const old = x.age === 'old';
  const [c0, c1, c2] = look.colors.map((c, i) => hex(c, [0x8a3a2a, 0x3a3a4a, 0xc8a050][i]));
  // ---------------- appearance
  let skin = hex(look.skin, 0xe0ac85);
  if (race === 'cogborn') skin = mix(hex(look.skin, 0xb5893b), 0x8a7a6a, 0.2);
  const hairStyle = (race === 'cogborn' ? 'bald' : HAIR[look.hair || 'none'] || 'short') as HairStyle;
  const beard = race === 'cogborn' ? 'none' : BEARD[look.beard || 'none'] || 'none';
  const build = look.build < 0.82 ? 'slim' : look.build < 1.08 ? 'average' : look.build < 1.3 ? 'broad' : look.build < 1.5 ? 'stocky' : 'heavy';
  const app: Appearance = {
    skin, hair: hex(look.hairColor, 0x2b1d16), hairStyle, face: Math.floor(rnd(1) * 6),
    build: build as Appearance['build'], height: 1, bodyShape: fem, eyeColor: hex(x.eyeColor, [0x5a3a22, 0x3a6a9a, 0x6a7a3a, 0x3a2414][Math.floor(rnd(2) * 4)]),
    facialHair: beard as Appearance['facialHair'], beard: beard === 'beard', freckles: rnd(3) < 0.15 ? 0.5 : 0, scars: clamp(x.scars ?? 0, 0, 3), age: old ? 0.85 : clamp(rnd(4) * 0.35, 0, 1),
  };
  app.eyeShape = EYES[look.eyes || ''] ?? Math.floor(rnd(5) * 3);
  app.jaw = race === 'giant' ? 6 : look.build > 1.35 ? (rnd(6) < 0.5 ? 1 : 6) : Math.floor(rnd(6) * 8);
  app.nose = race === 'giant' ? 2 : race === 'beastkin' ? 6 : Math.floor(rnd(7) * 7);
  app.mouth = Math.floor(rnd(8) * 5);
  app.brows = old ? 1 : Math.floor(rnd(9) * 4);
  app.ears = race === 'giant' ? 2 : Math.floor(rnd(10) * 3);
  // ---------------- outfit
  const o: Outfit = {};
  const boots = (c = 0x3a2618): LookPart => lp('sc_boots_tall', c);
  const t: Trims = { trim: c2, btn: c2 };
  switch (look.outfit) {
    case 'captainCoat': {
      const long = (x.coatLen ?? 1) > 1.1;
      o.torso = lp('sc_waistcoat', hex(x.waistcoat, c1), { sleeve: 'long' }, { shirt: 0xe8dfc8, btn: c2, sash: x.sash ? hex(x.sash, c2) : undefined });
      o.torsoOuter = lp(long ? 'sc_frock_long' : 'sc_frock', c0, { sleeve: 'long', wear: x.tattered ? 0.6 : 0 }, { face: hex(x.lining, mix(c0, 0x000000, 0.35)), trim: c2, btn: c2 });
      o.legs = lp('sc_breeches', mix(c1, 0x2a2420, 0.3), {}, { shirt: 0xe0d8c4 });
      o.feet = boots(0x2a1c14);
      break;
    }
    case 'uniform': {
      const officer = !!x.officer;
      o.torso = lp('sc_waistcoat', c1, { sleeve: 'long' }, { shirt: 0xf0ece2, btn: c2 });
      o.torsoOuter = lp('sc_navycoat', c0, { sleeve: 'long' }, { face: officer ? c1 : mix(c1, c0, 0.15), trim: c2, btn: c2 });
      o.legs = lp('sc_breeches', c1, {}, { shirt: c1 });
      o.feet = boots(hex(x.boots, 0x1e1c22));
      break;
    }
    case 'cookApron': {
      o.torso = lp('sc_shirt', mix(c0, 0xf4efe4, 0.5), { sleeve: 'short' });
      o.torsoOuter = lp('sc_apron', c0, { sleeve: 'none' });
      o.legs = lp('sc_trousers', c1, {});
      o.feet = lp('sc_shoes_buckle', 0x2a2018, {}, { shirt: 0xe0d8c4 });
      break;
    }
    case 'vest': {
      o.torso = lp('sc_waistcoat', c0, { sleeve: rnd(11) < 0.5 ? 'short' : 'long' }, { shirt: mix(c1, 0xeee6d2, 0.55), btn: c2, sash: rnd(12) < 0.5 ? c2 : undefined, belt: 0x4a3020 });
      o.legs = lp('sc_trousers', mix(c1, 0x5a4a3a, 0.4), {});
      o.feet = race === 'giant' ? undefined : boots();
      break;
    }
    case 'robe': {
      o.torso = lp('sc_shirt', 0xe0d8c4, { sleeve: 'long' });
      o.torsoOuter = lp('sc_robe', c0, { sleeve: 'long' }, { trim: c2, sash: c1 });
      o.legs = lp('sc_trousers', mix(c0, 0x3a3a3a, 0.5), {});
      o.feet = lp('sc_shoes_buckle', 0x4a3424, {}, { shirt: mix(c1, 0xe0d8c4, 0.5) });
      break;
    }
    case 'armor': {
      o.torso = lp('sc_gambeson', c1, { sleeve: 'long' });
      o.torsoOuter = lp('sc_cuirass', mix(c0, 0x5a4030, 0.35), { sleeve: 'cap' }, { btn: c2, belt: 0x3a2416 });
      o.legs = lp('sc_trousers', mix(c1, 0x3a3030, 0.5), {});
      o.feet = boots(0x2a1c14);
      break;
    }
    case 'rags': {
      o.torso = lp('sc_rags', mix(c0, 0xb8a88a, 0.4), { sleeve: 'short', wear: 0.9 });
      o.legs = lp('sc_trousers', mix(c1, 0x7a6a50, 0.4), {});
      o.legsKind = 'shorts';
      break;
    }
    case 'harness': {
      o.torso = { tex: 'c_bare', color: skin, sleeve: 'none' };
      o.torsoOuter = lp('sc_harness', mix(c0, 0x3a2416, 0.5), { sleeve: 'none' }, { btn: c2, belt: mix(c0, 0x2a1a10, 0.4) });
      o.legs = lp('sc_trousers', c1, {});
      if (race !== 'giant') o.feet = boots(0x2a1c14);
      break;
    }
    case 'plates': {
      o.torso = lp('sc_plates', c0, { sleeve: 'long' }, { btn: mix(c0, 0xffffff, 0.3), worn: rnd(13) });
      o.legs = lp('sc_plates', mix(c0, 0x404040, 0.25), {}, { btn: mix(c0, 0xffffff, 0.3) });
      o.hands = lp('sc_plates', mix(c0, 0x303030, 0.3), {}, { btn: mix(c0, 0xffffff, 0.3) });
      o.feet = lp('sc_plates', mix(c0, 0x303030, 0.35), {}, { btn: mix(c0, 0xffffff, 0.3) });
      break;
    }
    default: {
      o.torso = lp('sc_shirt', c0, { sleeve: 'long' });
      o.legs = lp('sc_trousers', c1, {});
      o.feet = boots();
    }
  }
  // a hat presses the hair flat (the hat itself is a modelled prop)
  const hat = look.hat && look.hat !== 'none' ? look.hat : '';
  if (hat && hat !== 'bandana') (o as Outfit & { hatFlat?: boolean }).hatFlat = true;
  if (x.eyepatch) { /* the patch is a prop; the eye under it stays painted */ }
  // ---------------- proportions
  const g = clamp(look.build, 0.6, 1.9);
  const extraGirth = g > 1.5 ? 1 + (g - 1.5) * 0.5 : g < 0.75 ? 0.94 : 1;
  const giant = race === 'giant', sky = race === 'skyborn', cog = race === 'cogborn';
  const prop: Proportions = {
    legs: 1 + ((look.legs || 1) - 1) * 0.85,
    arms: 1 + ((look.arms || 1) - 1) * 0.8,
    torso: giant ? 1.04 : sky ? 1.03 : (look.height || 1) < 0.8 ? 0.94 : 1,
    neck: giant ? 0.85 : sky ? 1.12 : (look.head || 1) > 1.2 ? 0.8 : 1,
    head: (look.head || 1) * (giant ? 1.06 : 1) * ((look.height || 1) < 0.8 ? 1.08 : 1),
    girth: extraGirth * (giant ? 1.08 : sky ? 0.94 : 1),
    chest: giant ? 1.08 : (look.shoulders ?? 1) > 1.3 ? 1.05 : 1,
    armG: (g > 1.3 ? 1 + (g - 1.3) * 0.35 : g < 0.8 ? 0.92 : 1) * (giant ? 1.16 : 1) * (x.muscle ? 1 + (x.muscle - 1) * 0.5 : 1),
    legG: (g > 1.3 ? 1 + (g - 1.3) * 0.3 : g < 0.8 ? 0.93 : 1) * (giant ? 1.12 : 1),
    shoulders: 1 + ((look.shoulders ?? 1) - 1) * 0.55,
    hips: fem > 0.5 ? 1.03 : 1,
    belly: clamp(look.belly ?? 0, 0, 1) * (cog ? 0 : 1),
    hands: giant ? 1.22 : x.forearm ? 1.08 : 1,
    feet: giant ? 1.12 : 1,
  };
  if (x.forearm) prop.armG = (prop.armG ?? 1) * (1 + (x.forearm - 1) * 0.12);
  const peg: BodySpec['peg'] = x.peg ? (rnd(14) < 0.5 ? 'L' : 'R') : '';
  return { app, outfit: o, prop, scale: scaleOf(look), race, fem, hat, weapon: look.weapon && look.weapon !== 'none' ? look.weapon : '', peg, eyepatch: !!x.eyepatch, seed };
}
