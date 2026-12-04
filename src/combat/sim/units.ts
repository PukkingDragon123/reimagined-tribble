// Weapon profiles (timings mirror chars/anims.ts so sim hits land on the animated blow) and unit factories.
import type { CrewMember, AnimalInstance, RaceId } from '../../data/types';
import { RACES } from '../../data/races';
import { CREW_POOL } from '../../data/crew';
import { FOES, type FoeDef } from '../../data/encounters';
import { PRESETS, pirateLook, marineGrunt, randomTownsfolk } from '../../chars/presets';
import type { CharLook } from '../../data/types';
import { Unit, type AiRole, type Team, type WeaponClass } from './types';

export interface Swing {
  anim: string; dur: number; hit: number;     // seconds at speed 1 (hit = when the blow lands)
  reach: number; arc: number;                 // metres past the radii, full cone angle (rad)
  mul: number; knock: number; lift: number; heavy: boolean;
  multi: number;                              // max targets
  lunge: number;                              // forward step (m) while swinging
  stamina: number;
}
export interface Ranged { range: number; dur: number; release: number; reload: number; speed: number; spread: number; mul: number; aim: number; anim: string }
export interface WeaponProfile { cls: WeaponClass; combo: Swing[]; ranged: Ranged | null; reach: number }

const D2R = Math.PI / 180;
const sw = (anim: string, dur: number, hitU: number, reach: number, arcDeg: number, mul: number, knock: number, o: Partial<Swing> = {}): Swing =>
  ({ anim, dur, hit: dur * hitU, reach, arc: arcDeg * D2R, mul, knock, lift: 0, heavy: false, multi: 3, lunge: 0.25, stamina: 6, ...o });

export const WEAPONS: Record<WeaponClass, WeaponProfile> = {
  blade: { cls: 'blade', reach: 1.55, ranged: null, combo: [
    sw('attack_slash', 0.42, 0.36, 1.55, 110, 1, 2.2), sw('attack_slash', 0.357, 0.36, 1.55, 110, 1, 2.4),
    sw('attack_heavy', 0.62, 0.4, 1.7, 130, 1.7, 8.5, { heavy: true, lift: 2.6, lunge: 0.7, stamina: 12 })] },
  knives: { cls: 'knives', reach: 1.2, ranged: null, combo: [
    sw('attack_slash', 0.24, 0.42, 1.2, 70, 0.6, 1.2, { multi: 1, lunge: 0.2 }), sw('attack_slash', 0.24, 0.42, 1.2, 70, 0.6, 1.2, { multi: 1, lunge: 0.2 }),
    sw('attack_slash', 0.24, 0.42, 1.2, 70, 0.7, 1.5, { multi: 1, lunge: 0.2 }), sw('attack_heavy', 0.5, 0.35, 1.35, 90, 1.5, 7, { heavy: true, lift: 2, lunge: 0.6, stamina: 10 })] },
  blunt: { cls: 'blunt', reach: 1.45, ranged: null, combo: [
    sw('attack_slash', 0.56, 0.5, 1.45, 90, 1.1, 3.2, { multi: 2 }), sw('attack_slash', 0.5, 0.5, 1.45, 90, 1.1, 3.4, { multi: 2 }),
    sw('attack_heavy', 0.62, 0.4, 1.55, 110, 1.8, 9.5, { heavy: true, lift: 3.2, lunge: 0.6, stamina: 12 })] },
  heavy: { cls: 'heavy', reach: 2.1, ranged: null, combo: [
    sw('attack_slash', 0.95, 0.52, 2.1, 160, 1.5, 6.5, { multi: 5, lift: 1.5, lunge: 0.4, stamina: 12 }),
    sw('attack_heavy', 0.9, 0.56, 2.2, 120, 2.2, 11, { heavy: true, multi: 5, lift: 4, lunge: 0.6, stamina: 18 })] },
  spear: { cls: 'spear', reach: 2.3, ranged: { range: 9, dur: 0.6, release: 0.24, reload: 3.0, speed: 26, spread: 0.03, mul: 1.2, aim: 0.45, anim: 'shoot' }, combo: [
    sw('attack_slash', 0.62, 0.52, 2.3, 40, 1.1, 3, { multi: 2, lunge: 0.35 }), sw('attack_heavy', 0.6, 0.4, 2.5, 40, 1.6, 7.5, { heavy: true, multi: 2, lunge: 0.9, lift: 1.5, stamina: 10 })] },
  pistol: { cls: 'pistol', reach: 1.35, ranged: { range: 13, dur: 0.75, release: 0.12, reload: 2.4, speed: 70, spread: 0.05, mul: 1.6, aim: 0.35, anim: 'shoot' }, combo: [
    sw('attack_slash', 0.5, 0.5, 1.35, 80, 0.9, 3, { multi: 1 }), sw('attack_heavy', 0.62, 0.4, 1.4, 90, 1.4, 7, { heavy: true, lift: 2 })] },
  long: { cls: 'long', reach: 1.5, ranged: { range: 22, dur: 0.8, release: 0.08, reload: 3.4, speed: 85, spread: 0.025, mul: 2.2, aim: 0.75, anim: 'shoot' }, combo: [
    sw('attack_slash', 0.7, 0.52, 1.5, 80, 1, 4.5, { multi: 1 }), sw('attack_heavy', 0.9, 0.56, 1.6, 90, 1.5, 8, { heavy: true, lift: 2.5 })] },
  fists: { cls: 'fists', reach: 1.15, ranged: null, combo: [
    sw('attack_slash', 0.26, 0.42, 1.15, 70, 0.7, 1.8, { multi: 1 }), sw('attack_slash', 0.26, 0.42, 1.15, 70, 0.7, 1.8, { multi: 1 }),
    sw('attack_heavy', 0.62, 0.4, 1.3, 90, 1.7, 8.5, { heavy: true, lift: 2.8, lunge: 0.6, stamina: 10 })] },
  beast: { cls: 'beast', reach: 1.3, ranged: null, combo: [
    sw('attack', 0.7, 0.55, 1.3, 90, 1, 4, { multi: 2, lunge: 0.5 }), sw('attack', 0.7, 0.55, 1.4, 100, 1.3, 7, { heavy: true, multi: 2, lift: 2, lunge: 0.8 })] },
};

export function weaponClass(id: string | null | undefined): WeaponClass {
  switch (id) {
    case 'cutlass': case 'sabre': case 'sword': return 'blade';
    case 'knives': case 'dagger': return 'knives';
    case 'wrench': case 'pan': case 'cane': case 'club': case 'bottle': return 'blunt';
    case 'flintlock': case 'pistol': return 'pistol';
    case 'musket': case 'rifle': return 'long';
    case 'harpoon': case 'spear': return 'spear';
    case 'anchor': case 'axe': case 'hammer': return 'heavy';
    default: return 'fists';
  }
}

// ------------------------------------------------------------------------------------------------ creature sizes (approx; the view refines them)
export const CREATURE_SIZE: Record<string, { r: number; h: number; speed: number; mass: number }> = {
  woolwyrm: { r: 0.62, h: 1.1, speed: 4.4, mass: 3 }, crabbit: { r: 0.34, h: 0.5, speed: 4.8, mass: 0.6 }, bellowhog: { r: 0.55, h: 1.0, speed: 4.0, mass: 2.2 },
  lanternray: { r: 0.5, h: 0.9, speed: 4.2, mass: 0.8 }, barnacow: { r: 0.8, h: 1.5, speed: 3.4, mass: 4 }, gulliath: { r: 0.5, h: 1.3, speed: 5.4, mass: 1.2 },
  puffgrouse: { r: 0.34, h: 0.6, speed: 5, mass: 0.5 }, snapjaw: { r: 0.6, h: 0.7, speed: 4.4, mass: 2 },
};

const CREW_ROLE: Record<string, AiRole> = { leader: 'frontline', tank: 'frontline', bruiser: 'frontline', ranged: 'ranged', skirmisher: 'skirmisher', healer: 'healer', support: 'support', rogue: 'thief' };
const FOE_ROLE: Record<string, AiRole> = { brawler: 'frontline', gunner: 'ranged', rifleman: 'ranged', brute: 'brute', captain: 'boss', officer: 'frontline', beast: 'beast', skirmisher: 'skirmisher', boss: 'boss', coward: 'coward' };

function body(u: Unit, race: RaceId, height: number, build: number) {
  const m = RACES[race]?.mods ?? RACES.human.mods;
  u.race = race; u.knockResist = Math.max(-0.3, Math.min(0.92, m.knockbackResist)); u.swim = m.swim;
  u.height = 1.78 * height; u.radius = Math.max(0.3, Math.min(0.75, 0.34 * Math.sqrt(height) * (0.75 + build * 0.25)));
  u.mass = Math.max(0.5, height * height * (0.7 + build * 0.3)); u.poise = race === 'giant' ? 28 : 0;
  u.flying = race === 'skyborn';
  return m;
}

let nextId = 1;
export function resetUnitIds() { nextId = 1; }

export function crewUnit(c: CrewMember, team: Team = 0): Unit {
  const u = new Unit(nextId++, team, c.isCaptain ? 'captain' : 'crew', c.name);
  u.crewId = c.id; u.title = c.title; u.look = c.look; u.personality = c.personality ? '' : '';
  u.weapon = c.look.weapon ?? 'fists'; u.wclass = weaponClass(u.weapon);
  const m = body(u, c.race, c.look.height ?? 1, c.look.build ?? 1);
  u.maxHp = Math.max(20, c.maxHp); u.hp = Math.max(1, Math.min(u.maxHp, c.hp || u.maxHp));
  u.str = c.stats.str; u.agi = c.stats.agi; u.grit = c.stats.grit; u.wit = c.stats.wit;
  u.dmg = 6 + u.str * 1.1; u.speed = 4.3 * m.speed * (1 + (u.agi - 5) * 0.02);
  u.maxStamina = 100 + (c.stamina > 100 ? c.stamina - 100 : 0); u.stamina = u.maxStamina;
  u.morale = c.morale ?? 70; u.role = c.isCaptain ? 'player' : CREW_ROLE[c.role] ?? 'frontline';
  u.skills = c.isCaptain ? [] : [c.ability];
  if (c.isCaptain) { u.speed = 4.7; u.maxEnergy = 100 + (c.skills.includes('c_lungs') ? 20 : 0); u.energy = 40; u.ctl = 'player'; }
  if (c.role === 'tank') { u.armor = 0.15; u.poise = Math.max(u.poise, 18); }
  const t = CREW_POOL.find((x) => x.id === c.id);
  if (t) u.barks = { hurt: [t.barks.hurt], win: [t.barks.win], aggro: t.barks.idle.slice(0, 1) };
  return u;
}

export function companionUnit(a: AnimalInstance, team: Team = 0): Unit {
  const u = new Unit(nextId++, team, 'companion', a.name);
  const z = CREATURE_SIZE[a.def] ?? CREATURE_SIZE.woolwyrm;
  u.crewId = a.uid; u.creature = a.def; u.wclass = 'beast'; u.weapon = null; u.role = 'companion';
  u.radius = z.r; u.height = z.h; u.mass = z.mass; u.speed = z.speed; u.knockResist = 0.45; u.swim = 0.9; u.poise = 12;
  u.maxHp = a.maxHp; u.hp = Math.max(1, a.hp || a.maxHp); u.dmg = 10 + a.level * 2; u.str = 7; u.agi = 4; u.grit = 7;
  u.skills = a.def === 'woolwyrm' ? ['big_belch'] : [];
  u.order = { kind: 'follow', target: null, point: null, t: 0 };
  return u;
}

export function foeUnit(id: string, team: Team = 1, level = 1, name?: string): Unit {
  const f: FoeDef = FOES[id];
  if (!f) throw new Error('unknown foe ' + id);
  const u = new Unit(nextId++, team, f.boss ? 'boss' : f.body.creature ? 'beast' : 'foe', name ?? f.name);
  u.foeId = id; u.title = f.title ?? ''; u.boss = !!f.boss; u.foeRole = f.role; u.role = FOE_ROLE[f.role] ?? 'frontline';
  const sc = f.body.scale ?? 1;
  if (f.body.creature) {
    const z = CREATURE_SIZE[f.body.creature] ?? CREATURE_SIZE.crabbit;
    u.creature = f.body.creature; u.wclass = 'beast'; u.weapon = null;
    u.radius = z.r * sc; u.height = z.h * sc; u.mass = z.mass * sc * sc; u.speed = f.speed ?? z.speed; u.swim = 1; u.race = 'beastkin';
    u.knockResist = f.knockResist ?? Math.min(0.85, 0.2 + z.mass * 0.12); u.poise = z.mass * 6;
  } else {
    const look = foeLook(f);
    const race = (f.race ?? look.race ?? 'human') as RaceId;
    if (f.race && look.race !== f.race) { look.race = f.race; if (f.race === 'giant') { look.height = Math.max(look.height, 2.3); look.build = Math.max(look.build, 1.35); } }
    if (sc !== 1) look.height *= sc;
    const m = body(u, race, look.height, look.build);
    u.look = look; u.weapon = f.body.weapon !== undefined ? f.body.weapon : look.weapon ?? null; u.wclass = weaponClass(u.weapon);
    u.personality = f.body.personality ?? PRESETS[f.body.preset ?? '']?.personality ?? '';
    u.speed = f.speed ?? 4.0 * m.speed; if (f.knockResist != null) u.knockResist = f.knockResist;
  }
  const lv = 1 + 0.15 * (level - 1);
  u.maxHp = u.hp = Math.round(f.hp * lv); u.dmg = f.dmg * lv; u.armor = f.armor ?? 0; u.morale = f.morale ?? 70; u.minHp = f.minHp ?? 0;
  u.skills = (f.skills ?? []).slice(); u.barks = f.barks ?? {};
  if (u.boss) u.poise = Math.max(u.poise, 40);
  if (f.role === 'brute') u.poise = Math.max(u.poise, 30);
  u.str = 5 + Math.round(f.dmg / 6); u.agi = f.role === 'skirmisher' ? 8 : 5; u.grit = Math.round((f.armor ?? 0) * 20) + 4;
  return u;
}

/** the CharLook a foe is drawn with (a copy: callers may tweak it) */
export function foeLook(f: FoeDef): CharLook {
  const b = f.body; let l: CharLook;
  if (b.look) l = b.look;
  else if (b.preset && PRESETS[b.preset]) l = PRESETS[b.preset].look;
  else if (b.gen === 'marine') l = marineGrunt(b.seed ?? 1);
  else if (b.gen === 'towns') l = randomTownsfolk(b.seed ?? 1);
  else l = pirateLook(b.seed ?? 1);
  const c: CharLook = JSON.parse(JSON.stringify(l));
  if (b.weapon !== undefined) c.weapon = b.weapon ?? undefined;
  return c;
}
