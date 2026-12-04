// Types for the low-poly people port (Gacha Garage people -> Limbo Phobia HumanRig).
import type { BoneName, RegKey } from '../humanModel';
import type { LookPart } from '../humanRig';

/** secondary bones (rigs built with { secondary: true }); without them the parts ride the fallback bone */
export const SEC_BONES = ['pack', 'hair', 'coat', 'badge', 'bust'] as const;
export type SecBone = typeof SEC_BONES[number];
export const SEC_PARENT: Record<SecBone, BoneName> = { pack: 'chest', hair: 'head', coat: 'hips', badge: 'chest', bust: 'chest' };
export type BoneKey = BoneName | SecBone;

/**
 * A segment: a prism between two horizontal cross-sections (rectangles with chamfered corners).
 * b / t: [cx, cz, hx, hz] at y0 / y1. ch: chamfer (fraction of the smaller half-size).
 * mat: painter key; part: anatomical name the painters use; caps: which end caps to build.
 */
export interface Seg {
  part: string; bone: BoneKey; mat: string; reg: RegKey;
  y0: number; y1: number; b: number[]; t: number[];
  ch: number; caps: 'both' | 'top' | 'bot' | 'none'; dens: number;
  block?: 'face';
  rot?: { p: number[]; e: number[] };
  /** hair edge cut (paint) */
  cut?: string;
  /** also emit the inside (reversed winding, painted as lining) */
  inner?: boolean;
  /** drop side faces whose normal z is above this (an open front: coats, the hazmat hood's face opening) */
  open?: number;
  /** skin the bottom / top ring half onto this bone too (no crack where a torso segment was split at a joint) */
  blendBot?: BoneKey; blendTop?: BoneKey;
  /** side of the body for mirrored limbs: 1 left, -1 right, 0 centre */
  side: number;
  /** garment layer this shell belongs to (paint) */
  layer?: string;
  /** SALTCROWN: 16-sided rings (each chamfer is a three-facet arc): rounder limbs and trunks (giants' anatomy) */
  round?: boolean;
  /** SALTCROWN: superellipse rings with this many sides (ring[4] / ring[5]: front / back exponents, default 2.4 / 2.2) */
  ell?: number;
  /** SALTCROWN: a crafted sheet (lofted surface) instead of a ring prism: skull, hair, hats (see Sheet) */
  sheet?: Sheet;
}

/**
 * SALTCROWN: a lofted surface S(u, v) (rest pose, metres) meshed on a grid and textured as ONE continuous rectangle
 * in the segment's region (no per-face padding): skulls, hair shells and locks, brims, crowns. Convention: u runs
 * round (x = sin a, z = cos a with a growing), v runs up (or outward); cross(dS/du, dS/dv) is the outside (flip
 * otherwise). The painters get the texel's surface point from `at` (u, v) and c.gu / c.gv.
 */
export interface Sheet {
  at: (u: number, v: number, out: number[]) => void;
  /** mesh grid parameters (columns in u, rows in v; both include the ends) */
  us: number[]; vs: number[];
  /** u wraps round (the last column is u = 1 = u = 0) */
  wrap?: boolean;
  /** inside-out orientation */
  flip?: boolean;
  /** clip v per column (hairlines, mouth openings): vertices are pulled into [vmin(u), vmax(u)] */
  vmin?: (u: number) => number; vmax?: (u: number) => number;
  /** the texture folds at v = 0.5 (a brim's top and underside share texels; v 0..0.5 is the painted side) */
  fold?: boolean;
  /** metric size of the texture rect (u length, v length) */
  w: number; h: number;
  /** what the painters see as c.kind (default 'side') */
  kind?: 'side' | 'top' | 'bot';
  /** fallback normal where the surface degenerates (poles) */
  pole?: number[];
}

/** a resolved garment: what the painters need from an Outfit LookPart */
export interface Garm {
  kind: string; tex: string; item: string;
  col: number[]; col2?: number[]; col3?: number[];
  blood: number; wear: number;
  sleeve?: 'none' | 'cap' | 'short' | 'long';
  lp?: LookPart;
}

export interface Dress {
  top?: Garm; outer?: Garm; bottom?: Garm; legsKind: 'none' | 'pants' | 'shorts' | 'skirt' | 'brief';
  feet?: Garm; hands?: Garm; hat?: Garm; eyes?: Garm; mask?: Garm; back?: Garm & { size: number }; wrist?: Garm;
  /** visible sleeve of the outermost torso layer */
  sleeve: 'none' | 'cap' | 'short' | 'long';
  /** the top's hem is tucked into the trousers */
  tuck: boolean;
  /** hair pressed flat by a cosmetic hat */
  hatFlat: boolean;
  /** one-piece suit (jumpsuit, coveralls, hazmat): no waistband */
  suit: '' | 'jumpsuit' | 'coverall' | 'hazmat' | 'guard';
  /** hazmat suit details */
  hazmat?: { col: number[]; num: string; pattern: string; wear: number; stains: string; patch: string };
  /** researcher extras */
  badge?: { col: number[]; name: string };
  clipboard?: boolean;
  /** SALTCROWN: a wooden peg below this knee */
  peg?: 'L' | 'R';
  /** SALTCROWN: sculpted anatomy (giants) */
  anat?: import('../humanRig').Anatomy;
  /** SALTCROWN: a wide buckled belt / a knotted sash at the waist */
  belt?: Garm; sash?: Garm;
  /** SALTCROWN race features (limbo/humanRig RaceDress) */
  race?: import('../humanRig').RaceDress;
}

export interface FaceSpec {
  iris: number[]; eyeW: number; eyeH: number; /** eye spacing multiplier (1 = a person's) */ eyeGap?: number; tilt: number; lid: 'double' | 'mono' | 'hooded';
  eyeShape: number; brows: number; browW: number; browArch: number; nose: number; mouth: number; ears: number;
  lipFull: number; lipstick?: number[]; blush: number;
  makeup?: { liner?: number; lash?: number; shadow?: number[] | null; blush?: number[]; highlight?: number; lower?: boolean };
  stubble: number; facial: string; freckles: number; scars: number; age: number;
  glasses?: { kind: 'rect' | 'round' | 'sun' | 'goggles'; col: number[]; thick: number };
  /** jaw width, chin, cheekbones, overall width, lower-face length, cheek hollow (humanLooks ShapeK) */
  shape: { jaw: number; chin: number; cheek: number; wide: number; long: number; hollow: number };
  tattoo?: string;
  /** baked expression for the condition ('' | 'pain' | 'fear') */
  expr: string;
  /** a mannequin's moulded face: the relief only, no eyes, brows or lips painted */
  blank?: boolean;
  /** SALTCROWN: a leather patch over one eye (1 the character's left, -1 the right) */
  patch?: { side: number; col: number[] };
  /** SALTCROWN beastkin: a dark mask band across the eyes (raccoon) */
  bandit?: number[];
  /** SALTCROWN cogborn: a riveted brass faceplate with a glass screen (glowing eyes) or a visor slit, and a speaker grille */
  robot?: { screen: boolean; glow: number[]; brass: number[] };
}

export interface HairSpec { style: string; col: number[]; hi: number[]; grey: boolean; part: number; volume: number }

export interface GGSpec {
  seed: number;
  fem: number; w: number; mass: number; belly: number; bust: number; age: number;
  skin: number[];
  hair: HairSpec;
  face: FaceSpec;
  dress: Dress;
  sole: number;
}

/** proportions: landmark heights / widths in metres (rest pose, feet on y = 0, facing +z, +x = the character's left) */
export interface Props {
  H: number; hu: number; fem: number; w: number; s: number;
  crown: number; chin: number; neckBase: number; shoulderY: number; bustY: number; waistY: number; pelvisY: number;
  hipY: number; crotchY: number; kneeY: number; ankleY: number; elbowY: number; wristY: number; tipY: number; knuckY: number; fing2Y: number;
  shX: number; armZ: number; hipX: number;
  chestTopX: number; bustX: number; waistX: number; hipsX: number; hipsZ: number; chestZ: number; waistZ: number;
  bust: number; belly: number; thighX: number; armX: number; footL: number; footX: number;
  hw: number; hd: number; hcz: number; zf: number;
  eyeY: number; browY: number; noseY: number; mouthY: number; hairY: number; earTop: number; earBot: number; napeY: number;
  /** joint heights of the rig's torso bones */
  spineJ: number; chestJ: number; neckJ: number; headJ: number;
  sole: number;
}
