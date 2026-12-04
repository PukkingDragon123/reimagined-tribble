// SALTCROWN bestiary (the Wide Brine): the eight hand-designed species of the Cradle Shoals, written as OddWorld
// bestiary entries (bestiary.ts) so the same engine sculpts, paints, rigs and animates them. Each is built around ONE
// signature idea; the sculpt recipes (trunk cross-sections, skull, limbs, parts) are in species/brine.ts and the extra
// bones in species/brineRig.ts. Data only (worker-safe, no imports beyond types).
import type { Beast } from '../bestiary';

const LEGS = (k: number): number[] => [0.62 * k, 0.72 * k, 0.52 * k, 0.46 * k, 0.48 * k];

export const BRINE_BEASTS: Record<string, Beast> = {
  woolwyrm: {
    id: 'woolwyrm', name: 'Woolwyrm', latin: 'Ovidraco ventricosus', role: 'grazer', plan: 'quadruped', lineage: 'vertebrate', cover: 'fur',
    concept: 'A sheep built around a furnace: a round barrel of a belly under a cloud of small curls, golden scutes underneath where the fleece gives out, stubby black-stockinged legs on little hooves, a dark Suffolk face, big heavy-lidded dopey eyes that never quite agree, small ram horns curled tight to the head, droopy ears, two stubby leathery wings that flap and achieve nothing, and a short tufted tail. Swallows anything; belches fire.',
    genes: ['vert_quadruped', 'leg_hooved', 'wing_patagium', 'ears', 'eye_camera', 'molars', 'fat_stores', 'endotherm', 'live_birth'],
    sliders: { size: 0.22, len: 0.45, girth: 1, legLen: 0.0, legThick: 0.9, neck: 0.15, head: 0.5, tail: 0.32 },
    colors: { base: ['bone', 4], belly: ['coral', 4], pattern: ['fur', 1], accent: ['coral', 3], eye: ['fur', 1] }, pattern: 'plain', patScale: 1,
    form: {
      trunk: [[0.58, 0.56, 0.72], [0.84, 0.64, 0.84], [0.82, 0.6, 0.8], [0.62, 0.56, 0.6]], neckR: 0.62, nAng: 0.38, neckK: 0.7, headK: 0.9, snoutK: 1.05,
      hK: 1.18, foreK: 1.02, hindK: 1.0, foreT: 1.2, hindT: 1.25, slope: 0.02, tailK: 0.42, scale: 1.7,
      skull: { rx: [0.36, 0.48, 0.52, 0.46, 0.38, 0.32, 0.27, 0.22], ry: [0.38, 0.5, 0.5, 0.44, 0.38, 0.34, 0.3, 0.24], hy: [0.06, 0.16, 0.18, 0.14, 0.08, 0.03, -0.01, -0.05], eye: [0.26, 1.05, 0.95, 0.12], cap: 0.25 },
      eyes: { pupil: 'round' }, fore: LEGS(1.1), hind: LEGS(1.15), parts: [],
    },
  },
  crabbit: {
    id: 'crabbit', name: 'Crabbit', latin: 'Lepocarcinus curiosus', role: 'scavenger', plan: 'quadruped', lineage: 'vertebrate', cover: 'fur',
    concept: 'A tide-pool rabbit wearing half a crab: soft sandy fur and two enormous ears up front, a coral shell saddle over its back and two big snipping pincers where a rabbit keeps its forepaws tucked. Twitchy nose, round curious eyes, a cotton tail under the shell.',
    genes: ['vert_quadruped', 'leg_padded', 'ears', 'eye_camera', 'molars', 'endotherm', 'live_birth'],
    sliders: { size: 0.0, len: 0.3, girth: 0.85, legLen: 0.25, legThick: 0.7, neck: 0.1, head: 0.65, tail: 0.0 },
    colors: { base: ['sand', 3], belly: ['bone', 5], pattern: ['sand', 2], accent: ['coral', 3], eye: ['ink', 1] }, pattern: 'plain', patScale: 1,
    form: {
      trunk: [[0.46, 0.5, 0.55], [0.52, 0.58, 0.58], [0.52, 0.6, 0.55], [0.5, 0.62, 0.5]], neckR: 0.6, nAng: 0.32, neckK: 0.55, headK: 1.05, snoutK: 0.55,
      hK: 1.08, foreK: 0.78, hindK: 1.0, foreT: 0.85, hindT: 1.1, slope: -0.05, tailK: 0.25, scale: 1.3,
      skull: { rx: [0.4, 0.52, 0.56, 0.52, 0.44, 0.36, 0.3, 0.24], ry: [0.4, 0.52, 0.54, 0.46, 0.38, 0.32, 0.27, 0.21], hy: [0.06, 0.16, 0.18, 0.13, 0.05, 0.0, -0.03, -0.05], eye: [0.3, 1.0, 0.85, 0.11], cap: 0.25 },
      eyes: { pupil: 'round' }, fore: LEGS(0.8), hind: LEGS(1.05), earK: 1.6, parts: [],
    },
  },
  bellowhog: {
    id: 'bellowhog', name: 'Bellowhog', latin: 'Follisus fabrilis', role: 'tank', plan: 'quadruped', lineage: 'vertebrate', cover: 'skin',
    concept: 'A barrel-chested hog whose snout grew into a smith\'s bellows: a long flat snout ending in a pleated leather accordion and a brass-ringed nozzle that pumps a gale. Pink-grey mottled hide, a bristle ridge down the spine, forward-flopping pig ears, a curly tail, small hard hooves.',
    genes: ['vert_quadruped', 'leg_hooved', 'ears', 'eye_camera', 'omni_teeth', 'tusks', 'fat_stores', 'endotherm', 'live_birth'],
    sliders: { size: 0.2, len: 0.55, girth: 0.95, legLen: 0.12, legThick: 0.7, neck: 0.05, head: 0.6, tail: 0.25 },
    colors: { base: ['hide', 4], belly: ['flesh', 5], pattern: ['hide', 3], accent: ['brass', 4], eye: ['ink', 1] }, pattern: 'mottled', patScale: 1,
    form: {
      trunk: [[0.54, 0.62, 0.74], [0.56, 0.6, 0.78], [0.5, 0.55, 0.66], [0.5, 0.56, 0.58]], neckR: 0.75, nAng: 0.12, neckK: 0.55, headK: 0.95, snoutK: 1.0,
      hK: 1.12, foreK: 0.8, hindK: 0.82, foreT: 0.95, hindT: 1.0, slope: 0.04, tailK: 0.5, scale: 1.4,
      skull: { rx: [0.4, 0.5, 0.52, 0.46, 0.38, 0.32, 0.27, 0.24], ry: [0.38, 0.48, 0.46, 0.4, 0.33, 0.28, 0.24, 0.22], hy: [0.06, 0.14, 0.14, 0.1, 0.04, 0.0, -0.02, -0.03], eye: [0.24, 1.1, 0.95, 0.09], cap: 0.3 },
      eyes: { pupil: 'round' }, fore: LEGS(0.95), hind: LEGS(1.0), parts: [],
    },
  },
  lanternray: {
    id: 'lanternray', name: 'Lanternray', latin: 'Lucerniraja vespera', role: 'flyer', plan: 'quadruped', lineage: 'vertebrate', cover: 'skin',
    concept: 'A manta that swims through dusk air: a flat diamond of a body almost all wing, two curled horn-lobes either side of a wide mouth, eyes set out on the corners of its head, a whip tail, a dark slate back with pale freckles and a belly that glows like a ship\'s lantern through its skin.',
    genes: ['vert_quadruped', 'wing_patagium', 'eye_camera', 'biolum', 'endotherm', 'live_birth'],
    sliders: { size: 0.18, len: 0.4, girth: 1, legLen: 0.1, legThick: 0.4, neck: 0.0, head: 0.55, tail: 0.95 },
    colors: { base: ['slate', 2], belly: ['glowAmber', 3], pattern: ['sky', 4], accent: ['glowAmber', 4], eye: ['ink', 1] }, pattern: 'spots', patScale: 0.8,
    form: {
      trunk: [[0.62, 0.3, 0.26], [0.66, 0.32, 0.28], [0.5, 0.28, 0.24], [0.34, 0.24, 0.2]], neckR: 0.9, nAng: 0.0, neckK: 0.15, headK: 1.0, snoutK: 0.5,
      hK: 0.5, foreK: 0.4, hindK: 0.4, foreT: 0.5, hindT: 0.5, slope: 0, tailK: 1.4, scale: 1.9,
      skull: { rx: [0.5, 0.6, 0.62, 0.6, 0.56, 0.5, 0.44, 0.36], ry: [0.26, 0.28, 0.28, 0.26, 0.22, 0.2, 0.18, 0.15], hy: [0.02, 0.06, 0.06, 0.04, 0.02, 0.0, -0.02, -0.03], eye: [0.2, 0.3, 0.8, 0.1], cap: 0.1 },
      eyes: { pupil: 'round' }, fore: LEGS(0.4), hind: LEGS(0.4), parts: [],
    },
  },
  barnacow: {
    id: 'barnacow', name: 'Barnacow', latin: 'Bos cirripedius', role: 'tank', plan: 'quadruped', lineage: 'vertebrate', cover: 'skin',
    concept: 'A placid sea cow that wades between islands and lets the sea grow on it: a heavy dun-and-cream cow whose back, brow and shoulders are crusted with clusters of real barnacles, wet kelp strands hanging off the crust, short stubby horns, a big soft muzzle and a calm long-lashed eye.',
    genes: ['vert_quadruped', 'leg_hooved', 'ears', 'eye_camera', 'molars', 'horns', 'fat_stores', 'endotherm', 'live_birth'],
    sliders: { size: 0.32, len: 0.55, girth: 0.9, legLen: 0.2, legThick: 0.8, neck: 0.2, head: 0.55, tail: 0.45 },
    colors: { base: ['sand', 2], belly: ['bone', 4], pattern: ['bone', 4], accent: ['stone', 4], eye: ['fur', 1] }, pattern: 'saddle', patScale: 1,
    form: {
      trunk: [[0.5, 0.6, 0.7], [0.56, 0.6, 0.8], [0.52, 0.56, 0.72], [0.52, 0.58, 0.6]], neckR: 0.6, nAng: 0.18, neckK: 0.85, headK: 0.85, snoutK: 1.0,
      hK: 1.1, foreK: 0.92, hindK: 0.92, foreT: 1.05, hindT: 1.1, slope: 0.02, tailK: 0.9, scale: 1.5,
      skull: { rx: [0.38, 0.5, 0.52, 0.46, 0.4, 0.36, 0.32, 0.3], ry: [0.36, 0.46, 0.46, 0.4, 0.34, 0.3, 0.28, 0.26], hy: [0.06, 0.14, 0.14, 0.1, 0.04, 0.0, -0.02, -0.04], eye: [0.22, 1.15, 1.0, 0.09], cap: 0.3 },
      eyes: { pupil: 'round' }, fore: LEGS(1.0), hind: LEGS(1.05), parts: [],
    },
  },
  gulliath: {
    id: 'gulliath', name: 'Gulliath', latin: 'Larus rapax maximus', role: 'stalker', plan: 'biped', lineage: 'vertebrate', cover: 'fur',
    concept: 'A herring gull the size of a rowboat and the manners of a tax collector: white head and breast, slate-grey mantle, black wingtips with white mirrors, a long yellow hooked bill with the red spot, pink webbed feet, and a pale, narrow, judging eye.',
    genes: ['vert_biped', 'wing_patagium', 'beak', 'eye_camera', 'endotherm', 'egg_clutch'],
    sliders: { size: 0.12, len: 0.5, girth: 0.6, legLen: 0.25, legThick: 0.45, neck: 0.35, head: 0.5, tail: 0.3 },
    colors: { base: ['snow', 5], belly: ['snow', 5], pattern: ['slate', 4], accent: ['ochre', 6], eye: ['straw', 5] }, pattern: 'plain', patScale: 1,
    form: {
      trunk: [[0.46, 0.52, 0.62], [0.5, 0.52, 0.66], [0.44, 0.46, 0.56], [0.36, 0.4, 0.4]], neckR: 0.6, nAng: 0.85, neckK: 0.8, headK: 0.95, snoutK: 1.25,
      hK: 1.0, foreK: 1, hindK: 0.7, foreT: 0.6, hindT: 0.6, slope: 0, tailK: 0.6, scale: 1.75,
      skull: { rx: [0.44, 0.54, 0.56, 0.5, 0.4, 0.3, 0.22, 0.14], ry: [0.42, 0.52, 0.52, 0.44, 0.32, 0.24, 0.18, 0.12], hy: [0.08, 0.16, 0.18, 0.12, 0.04, 0.0, -0.02, -0.04], eye: [0.28, 0.9, 0.7, 0.08], cap: 0.2 },
      eyes: { pupil: 'round' }, fore: LEGS(0.5), hind: LEGS(0.55), parts: [],
    },
  },
  puffgrouse: {
    id: 'puffgrouse', name: 'Puffgrouse', latin: 'Tetrao follis', role: 'mite', plan: 'biped', lineage: 'vertebrate', cover: 'fur',
    concept: 'A plump meadow grouse that answers every fright by gulping air: a speckled brown teardrop with a red eyebrow comb, a stubby beak, a fanned barred tail and feathered legs, whose whole body balloons into a tight round ball (a bare orange air sac showing between the feathers) and floats off on the wind.',
    genes: ['vert_biped', 'wing_patagium', 'beak', 'eye_camera', 'endotherm', 'egg_clutch'],
    sliders: { size: 0.0, len: 0.15, girth: 1, legLen: 0.12, legThick: 0.55, neck: 0.12, head: 0.55, tail: 0.25 },
    colors: { base: ['soil', 4], belly: ['sand', 4], pattern: ['soil', 2], accent: ['coral', 4], eye: ['ink', 1] }, pattern: 'spots', patScale: 0.7,
    form: {
      trunk: [[0.52, 0.56, 0.66], [0.6, 0.6, 0.72], [0.56, 0.56, 0.62], [0.46, 0.5, 0.46]], neckR: 0.75, nAng: 0.75, neckK: 0.6, headK: 1.05, snoutK: 0.55,
      hK: 1.05, foreK: 1, hindK: 0.55, foreT: 0.8, hindT: 0.8, slope: 0, tailK: 0.5, scale: 1.15,
      skull: { rx: [0.44, 0.54, 0.56, 0.5, 0.42, 0.34, 0.26, 0.18], ry: [0.42, 0.52, 0.52, 0.44, 0.34, 0.26, 0.2, 0.14], hy: [0.08, 0.16, 0.18, 0.12, 0.04, 0.0, -0.02, -0.04], eye: [0.28, 0.9, 0.7, 0.1], cap: 0.2 },
      eyes: { pupil: 'round' }, fore: LEGS(0.7), hind: LEGS(0.75), parts: [],
    },
  },
  snapjaw: {
    id: 'snapjaw', name: 'Snapjaw Eel', latin: 'Muraena voratrix', role: 'stalker', plan: 'quadruped', lineage: 'vertebrate', cover: 'slime',
    concept: 'A reef moray that is seventy percent mouth: a thick muscular olive-brown eel mottled ochre with dark spots and a pale belly, a long dorsal fin ridge running into the tail, a huge hinged jaw lined with needle teeth that never quite closes, tube nostrils and small mean eyes set high behind the gape.',
    genes: ['vert_quadruped', 'eye_camera', 'carnassials', 'tail_fin', 'amphib_skin', 'spawn'],
    sliders: { size: 0.1, len: 0.5, girth: 0.55, legLen: 0.0, legThick: 0.3, neck: 0.6, head: 0.85, tail: 1.0 },
    colors: { base: ['olive', 3], belly: ['straw', 4], pattern: ['ochre', 4], accent: ['ink', 1], eye: ['straw', 5] }, pattern: 'mottled', patScale: 0.8,
    form: {
      trunk: [[0.4, 0.5, 0.5], [0.4, 0.5, 0.5], [0.36, 0.46, 0.46], [0.32, 0.42, 0.42]], neckR: 0.95, nAng: 0.1, neckK: 1.6, headK: 1.15, snoutK: 1.25,
      hK: 1.3, foreK: 0.3, hindK: 0.3, foreT: 0.3, hindT: 0.3, slope: 0, tailK: 2.2, scale: 1.5,
      skull: { rx: [0.4, 0.46, 0.46, 0.42, 0.36, 0.3, 0.24, 0.18], ry: [0.42, 0.48, 0.46, 0.4, 0.34, 0.28, 0.22, 0.16], hy: [0.06, 0.12, 0.12, 0.08, 0.03, 0.0, -0.02, -0.03], eye: [0.36, 0.95, 0.55, 0.07], cap: 0.2 },
      eyes: { pupil: 'round' }, fore: LEGS(0.3), hind: LEGS(0.3), parts: [],
    },
  },
};
