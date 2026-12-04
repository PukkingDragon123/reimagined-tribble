// CharLook (src/data/types.ts) -> a Limbo Phobia body: Appearance (skin, hair, beard, face features), Outfit (the
// SALTCROWN garments the gg pipeline paints: sc_* kinds in limbo/gg/spec.ts), the reshape Proportions that make the
// races and the crew's silhouettes (giants, the tiny round cook, long-legged skyborn), and the root scale.
import type { CharLook, RaceId } from '../data/types';
import type { Appearance, Outfit, HairStyle, LookPart, HatKind, RaceDress } from './limbo/humanRig';
import type { Proportions } from './limbo/reshape';

export interface BodySpec {
  app: Appearance;
  outfit: Outfit;
  prop: Proportions;
  /** root scale (1 = a 1.75 m adult) */
  scale: number;
  race: RaceId;
  /** feminine proportions 0..1 */
  fem: number;
  hat: HatKind | '';
  weapon: string;
  /** peg leg side, '' none */
  peg: '' | 'L' | 'R';
  /** eyepatch side, '' none */
  eyepatch: '' | 'L' | 'R';
  seed: number;
}

export const hex = (s: string | number | undefined | null, d: number) => {
  if (typeof s === 'number') return s;
  if (!s) return d;
  const v = parseInt(String(s).replace('#', ''), 16);
  return Number.isFinite(v) ? v : d;
};
export function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const mixHex = (a: number, b: number, t: number) => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lp = (tex: string, color: number, o: Partial<LookPart> = {}): LookPart => ({ tex, color, ...o });

const HAIR: Record<string, HairStyle> = {
  spiky: 'spiky', long: 'long', bun: 'bun', mohawk: 'mohawk', braids: 'cornrows', wild: 'curly', slick: 'undercut',
  topknot: 'topknot', afro: 'afro', pony: 'ponytail', short: 'short', buzz: 'buzz', bob: 'bob', mullet: 'mullet', receding: 'receding', wavy: 'wavy',
};
const BEARD: Record<string, string> = {
  none: 'none', stubble: 'stubble', full: 'beard', long: 'beard', braided: 'beard', moustache: 'moustache', goatee: 'goatee', mutton: 'chops',
  chops: 'chops', handlebar: 'handlebar', soul: 'soul_patch', chin_strap: 'chin_strap',
};
/** CharLook eyes -> humanLooks EYE_SHAPES (0 level, 1 narrow, 2 wide, 3 hooded, 4 tired, 5 deep-set) */
const EYES: Record<string, number> = { round: 2, sharp: 1, sleepy: 4, beady: 5, visor: 0, glow: 0, hooded: 3 };
/** CharLook hat -> the rig's hat kind ('cap' is the period flat cap; the steel helmet is painted as metal) */
const HAT: Record<string, HatKind> = { tricorn: 'tricorn', bandana: 'bandana', chef: 'chef', bicorne: 'bicorne', strawWide: 'strawWide', cap: 'flatcap', hood: 'hood', helmet: 'helmet', flatcap: 'flatcap' };

/** Femininity of a look: `extra.fem` when given, else a guess from hair and frame (documented in README). */
export function femOf(look: CharLook): number {
  const x = look.extra || {};
  if (typeof x.fem === 'number') return clamp(x.fem, 0, 1);
  if (look.race === 'cogborn') return 0.3;
  const h = look.hair || '';
  const long = h === 'bun' || h === 'long' || h === 'pony' || h === 'braids';
  return long && !look.beard ? 0.8 : 0.15;
}

/** The root scale: life size up to a tall human, then giants grow more slowly than their number (2.5 -> ~2.1x). */
export function scaleOf(look: CharLook) {
  const h = look.height || 1;
  return h <= 1.25 ? h : 1.25 + (h - 1.25) * 0.68;
}

const SNOUTS = ['dog', 'cat', 'boar', 'raccoon'] as const;
/** the race features a look shows in the body itself (RaceDress), or null for humans, giants and gillfolk */
export function raceDress(look: CharLook, skin: number, rnd: (k: number) => number): RaceDress | null {
  const x = look.extra || {};
  if (look.race === 'beastkin') {
    const sn = (typeof x.snout === 'string' ? x.snout : SNOUTS[Math.floor(rnd(20) * SNOUTS.length)]) as RaceDress['snout'];
    const ears = (typeof x.ears === 'string' ? x.ears : sn === 'boar' ? 'boar' : sn === 'crow' ? 'tuft' : sn === 'raccoon' ? 'round' : 'pointed') as RaceDress['ears'];
    const tail = (typeof x.tail === 'string' ? x.tail : sn === 'boar' ? 'curl' : sn === 'crow' ? 'fan' : sn === 'raccoon' ? 'ringed' : 'bushy') as RaceDress['tail'];
    const fur = hex(x.feather ?? x.fur, skin);
    const fur2 = hex(x.featherTip ?? x.fur2, mixHex(fur, sn === 'raccoon' ? 0x141214 : 0x1a1614, sn === 'raccoon' ? 0.75 : 0.45));
    return { snout: sn, ears, tail, tusks: !!x.tusks, fur, fur2, gilded: !!(x.gildedBeak ?? x.gilded) };
  }
  const wg = x.wings as unknown;
  if (look.race === 'skyborn' && wg !== false && wg !== 'none') {
    const col = hex(x.feather, mixHex(hex(look.hairColor, 0xe8e4ee), 0xf4f0ea, 0.3));
    const tip = hex(x.featherTip, mixHex(hex(look.colors?.[1], 0x3f4f7a), 0x202030, 0.2));
    return { wings: { col, tip } };
  }
  if (look.race === 'cogborn') {
    return { cog: { screen: !!x.screenFace, antenna: x.antenna !== false, glow: hex(x.glowColor, x.screenFace ? 0x7fe8ff : 0xffb050), brass: skin, boiler: true } };
  }
  return null;
}

/** Everything the builder needs from a look (pure, deterministic per look). */
export function bodySpec(look: CharLook): BodySpec {
  const x = look.extra || {};
  const seed = hashStr(JSON.stringify(look));
  const rnd = (k: number) => ((Math.imul(seed ^ (k * 0x9e3779b1), 2654435761) >>> 0) % 10000) / 10000;
  const race = look.race;
  const fem = femOf(look);
  const old = x.age === 'old';
  const [c0, c1, c2] = (look.colors || ['', '', '']).map((c, i) => hex(c, [0x8a3a2a, 0x3a3a4a, 0xc8a050][i]));
  // ---------------- appearance
  let skin = hex(look.skin, 0xe0ac85);
  if (race === 'cogborn') skin = mixHex(hex(look.skin, 0xb5893b), 0x8a7a6a, 0.2);
  const h0 = look.hair || 'none';
  const hairStyle: HairStyle = race === 'cogborn' ? 'none' : h0 === 'none' ? (race === 'gillfolk' || race === 'beastkin' ? 'none' : old ? 'bald' : 'shaved') : HAIR[h0] || h0;
  const beard = race === 'cogborn' ? 'none' : BEARD[look.beard || 'none'] || 'none';
  const b = look.build || 1;
  const build: Appearance['build'] = b < 0.82 ? 'slim' : b < 1.08 ? 'average' : b < 1.3 ? 'broad' : b < 1.5 ? 'stocky' : 'heavy';
  const app: Appearance = {
    skin, hair: hex(x.beardColor && h0 === 'none' ? x.beardColor : look.hairColor, 0x2b1d16), hairStyle, face: Math.floor(rnd(1) * 6),
    build, height: 1, bodyShape: fem, eyeColor: hex(x.eyeColor, [0x5a3a22, 0x3a6a9a, 0x6a7a3a, 0x3a2414][Math.floor(rnd(2) * 4)]),
    facialHair: beard, beard: beard === 'beard', freckles: rnd(3) < 0.15 ? 0.5 : 0, scars: clamp(Number(x.scars ?? 0), 0, 3), age: old ? 0.85 : clamp(rnd(4) * 0.35, 0, 1),
  };
  app.eyeShape = EYES[look.eyes || ''] ?? Math.floor(rnd(5) * 3);
  app.jaw = race === 'giant' ? 6 : b > 1.35 ? (rnd(6) < 0.5 ? 1 : 6) : Math.floor(rnd(6) * 8);
  app.nose = race === 'giant' ? 2 : old ? 5 : Math.floor(rnd(7) * 7);
  app.mouth = Math.floor(rnd(8) * 5);
  app.brows = old ? 1 : Math.floor(rnd(9) * 4);
  app.ears = race === 'giant' ? 2 : Math.floor(rnd(10) * 3);
  // ---------------- outfit
  const o: Outfit = {};
  const STOCK = 0xe2dccb;
  const tallBoots = (c = 0x2a1c14) => lp('sc_boots_tall', c);
  const barefoot = () => lp('sc_barefoot', skin);
  const wear = x.tattered ? 0.55 : 0.12;
  switch (look.outfit) {
    case 'captainCoat': {
      // a buttoned brocade waistcoat with a neckcloth, the braided frock coat over it, breeches, sea boots
      const wc = hex(x.waistcoat, mixHex(c1, 0x3a2c20, 0.35));
      o.torso = lp('sc_waistcoat', wc, { color2: mixHex(wc, 0xd8b060, 0.45), color3: 0xc9a24a });
      o.torsoOuter = lp('sc_frock', c0, { sleeve: 'long', item: x.gilded ? 'brocade captain coat' : 'captain coat', color2: hex(x.hatTrim ?? x.braid, 0xc9a24a), color3: hex(x.lining, mixHex(c0, 0x000000, 0.35)), wear });
      o.legs = lp('sc_breeches', mixHex(c1, 0x2a2420, 0.2), { color3: STOCK, wear: wear * 0.6 });
      o.feet = tallBoots();
      o.belt = lp('sc_belt', 0x3a2618);
      if (!x.tattered && x.sash !== false) o.sash = lp('sc_sash', hex(x.sashColor ?? x.lining, c2), { color2: mixHex(hex(x.sashColor ?? x.lining, c2), 0xffffff, 0.3) });
      break;
    }
    case 'uniform': {
      // the Azure Admiralty: white waistcoat and neckcloth, the blue coat with white facings, white breeches
      const officer = !!x.officer;
      o.torso = lp('sc_waistcoat', c1, { color2: c1, color3: c2 });
      o.torsoOuter = lp('sc_navy', c0, { sleeve: 'long', item: officer ? 'officer coat' : 'marine coat', color2: officer ? 0xf3f0e6 : mixHex(c1, c0, 0.08) });
      o.legs = lp('sc_breeches', c1, { color3: 0xf0ece2 });
      o.feet = officer ? tallBoots(hex(x.boots, 0x1e1c22)) : lp('sc_shoes_buckle', 0x1e1a1a);
      if (!officer) o.belt = lp('sc_belt', 0xe8e4da);
      break;
    }
    case 'cookApron': {
      o.torso = lp('sc_smock', 0xf2ece0, { sleeve: 'short', color2: 0xd8c8a0 });
      o.torsoOuter = lp('sc_apron', c0, { sleeve: 'none' });
      o.legs = lp('c_slacks', c1);
      o.feet = lp('sc_shoes_buckle', 0x3a2618);
      o.face = lp('c_scarf', c2, { item: 'scarf' });
      break;
    }
    case 'vest': {
      o.torso = lp('sc_smock', mixHex(c1, 0xeee6d2, 0.62), { sleeve: rnd(11) < 0.5 ? 'short' : 'long', color2: 0xc8b088 });
      o.torsoOuter = lp('sc_waistcoat', c0, { color2: mixHex(c0, c2, 0.45), color3: 0xc8a050 });
      o.legs = lp('sc_slops', mixHex(c1, 0xd8ccb0, 0.3), { wear: 0.2 });
      o.feet = race === 'giant' || race === 'gillfolk' || rnd(12) < 0.4 ? barefoot() : tallBoots();
      o.sash = lp('sc_sash', c2);
      break;
    }
    case 'robe': {
      o.torso = lp('sc_robe', c0, { sleeve: 'long', color2: c1, color3: c2 });
      o.legs = lp('c_slacks', mixHex(c0, 0x3a3a3a, 0.5));
      o.feet = lp('sc_shoes_buckle', 0x4a3424);
      break;
    }
    case 'armor': {
      o.torso = lp('sc_smock', c1, { sleeve: 'long', color2: mixHex(c1, 0x000000, 0.3) });
      o.torsoOuter = lp('sc_cuirass', c0, { color2: 0x4a2e1c });
      o.legs = lp('c_slacks', mixHex(c1, 0x3a3030, 0.5));
      o.feet = tallBoots();
      o.belt = lp('sc_belt', 0x3a2416);
      break;
    }
    case 'rags': {
      o.torso = lp('sc_rags', mixHex(c0, 0xb8a88a, 0.4), { sleeve: 'short', wear: 0.5 });
      o.legs = lp('sc_rags', mixHex(c1, 0x7a6a50, 0.4), { wear: 0.4 });
      o.feet = barefoot();
      break;
    }
    case 'harness': {
      o.torso = lp('c_bare', skin, { sleeve: 'none' });
      o.torsoOuter = lp('sc_harness', mixHex(c0, 0x3a2416, 0.5), { sleeve: 'none', color2: c2 });
      o.legs = lp('sc_slops', c1, { wear: 0.25 });
      o.feet = race === 'giant' ? barefoot() : tallBoots();
      break;
    }
    case 'plates': {
      o.torso = lp('sc_plates', c0, { sleeve: 'long' });
      o.legs = lp('sc_plates', mixHex(c0, 0x404040, 0.25));
      o.hands = lp('sc_gauntlet', mixHex(c0, 0x303030, 0.45), { item: 'iron gauntlets' });
      o.feet = lp('sc_feet_plates', mixHex(c0, 0x303030, 0.35));
      break;
    }
    default: {
      o.torso = lp('sc_smock', c0, { sleeve: 'long' });
      o.legs = lp('c_slacks', c1);
      o.feet = tallBoots();
    }
  }
  // ---------------- hat
  const hat: HatKind | '' = look.hat && look.hat !== 'none' ? HAT[look.hat] ?? '' : '';
  if (hat) {
    const felt = hex(x.hatColor, 0x1e1a18), trim = hex(x.hatTrim, 0xc9a24a), tweed = hex(x.hatColor, mixHex(c0, 0x4a4036, 0.55));
    const H: Record<string, LookPart> = {
      tricorn: lp('sc_felt', felt, { color2: trim, color3: hex(x.cockade, 0x1a1a1e) }),
      bicorne: lp('sc_felt', felt, { color2: trim, color3: hex(x.cockade, 0xf0ece2) }),
      strawWide: lp('sc_straw', hex(x.hatColor, 0xd8b878), { color2: c2 }),
      chef: lp('sc_chef', 0xf6f3ec),
      bandana: lp('sc_bandana', c2, { color2: 0xf0e8d8 }),
      flatcap: lp('sc_tweed', tweed, { color2: mixHex(tweed, 0xd8ccb0, 0.3) }),
      hood: lp('sc_hood', look.outfit === 'robe' ? c0 : mixHex(c0, 0x3a3630, 0.4), look.outfit === 'robe' ? { color2: c1 } : {}),
      helmet: lp('sc_helmet', hex(x.hatColor, 0x9a9ea4)),
    };
    o.head = { ...H[hat], hat };
  }
  // ---------------- peg leg, eyepatch
  const pegX = x.peg as unknown, patchX = x.eyepatch as unknown;
  const peg: BodySpec['peg'] = pegX ? (pegX === 'L' || pegX === 'R' ? pegX : rnd(14) < 0.5 ? 'L' : 'R') : '';
  const eyepatch: BodySpec['eyepatch'] = patchX ? (patchX === 'L' ? 'L' : 'R') : '';
  if (peg) o.peg = peg;
  // giants are sculpted, not just scaled: muscle masses, a low round belly, tapered limbs, hands with weight
  if (race === 'giant') o.anat = { mass: clamp(0.55 + (b - 1) * 0.6, 0.5, 1), belly: clamp(look.belly ?? (b >= 1.4 ? 0.85 : 0.55), 0, 1) };
  if (eyepatch) o.eyepatch = eyepatch;
  // ---------------- race features (interim: Limbo-kit muzzles, ears, tails, wings, brass head furniture until HEROKIT's
  // GLB parts load; Character drops a feature once its part is on)
  const rd = raceDress(look, skin, rnd);
  if (rd) o.race = rd;
  // ---------------- proportions (races by proportion)
  const g = clamp(b, 0.6, 1.9);
  const extraGirth = g > 1.5 ? 1 + (g - 1.5) * 0.5 : g < 0.75 ? 0.94 : 1;
  const giant = race === 'giant', sky = race === 'skyborn', cog = race === 'cogborn';
  const muscle = Number(x.muscle ?? 1), forearm = Number(x.forearm ?? 0);
  const prop: Proportions = {
    legs: 1 + ((look.legs || 1) - 1) * 0.85,
    arms: 1 + ((look.arms || 1) - 1) * 0.8,
    torso: giant ? 1.04 : sky ? 1.03 : (look.height || 1) < 0.8 ? 0.94 : 1,
    neck: giant ? 0.85 : sky ? 1.12 : (look.head || 1) > 1.2 ? 0.8 : 1,
    head: (look.head || 1) * (giant ? 1.06 : 1) * ((look.height || 1) < 0.8 ? 1.08 : 1),
    girth: extraGirth * (giant ? 1.08 : sky ? 0.94 : 1),
    chest: giant ? 1.08 : (look.shoulders ?? 1) > 1.3 ? 1.05 : 1,
    armG: (g > 1.3 ? 1 + (g - 1.3) * 0.35 : g < 0.8 ? 0.92 : 1) * (giant ? 1.16 : 1) * (muscle !== 1 ? 1 + (muscle - 1) * 0.5 : 1),
    legG: (g > 1.3 ? 1 + (g - 1.3) * 0.3 : g < 0.8 ? 0.93 : 1) * (giant ? 1.12 : 1),
    shoulders: 1 + ((look.shoulders ?? 1) - 1) * 0.55,
    hips: fem > 0.5 ? 1.03 : 1,
    belly: clamp(look.belly ?? 0, 0, 1) * (cog || race === 'giant' ? 0 : 1),
    hands: giant ? 1.22 : forearm ? 1.08 : 1,
    feet: giant ? 1.12 : 1,
  };
  if (forearm) prop.armG = (prop.armG ?? 1) * (1 + (forearm - 1) * 0.12);
  return { app, outfit: o, prop, scale: scaleOf(look), race, fem, hat, weapon: look.weapon && look.weapon !== 'none' ? look.weapon : '', peg, eyepatch, seed };
}
