// Recruitable crew templates. Three random beginners join at the start of each run.
import type { CrewMember, CharLook } from './types';

export type CrewTemplate = Omit<CrewMember, 'skills' | 'skillPoints' | 'level' | 'xp' | 'hp' | 'stamina' | 'energy' | 'injuries' | 'relationships' | 'loyalty' | 'morale'> & {
  baseLoyalty: number; barks: { hire: string; hurt: string; win: string; storm: string; idle: string[] };
};

const look = (l: Partial<CharLook> & Pick<CharLook, 'race' | 'skin' | 'outfit' | 'colors'>): CharLook =>
  ({ height: 1, build: 1, head: 1, arms: 1, legs: 1, ...l });

export const CAPTAIN_LOOK: CharLook = look({
  race: 'human', height: 0.92, build: 0.9, head: 1.18, arms: 1.05, legs: 0.95, skin: '#e8b98f', hair: 'wild', hairColor: '#2b1d16',
  eyes: 'round', outfit: 'captainCoat', colors: ['#a3242b', '#2f2a3a', '#d9a441'], hat: 'tricorn', weapon: 'cutlass', extra: { scars: 1 },
});

export const CREW_POOL: CrewTemplate[] = [
  {
    id: 'pim', name: 'Pim Saltwhistle', title: 'the Nervous Ladle', race: 'human', job: 'cook', role: 'support',
    look: look({ race: 'human', height: 0.66, build: 1.45, head: 1.35, arms: 0.85, legs: 0.7, belly: 0.9, skin: '#f0c4a0', hair: 'bun', hairColor: '#d98c3f', eyes: 'round', outfit: 'cookApron', colors: ['#f4efe4', '#7a4b2a', '#c23b2e'], hat: 'chef', weapon: 'pan' }),
    personality: 'Anxious perfectionist. Apologises to vegetables before chopping them.',
    dream: 'Cook a feast so good a Tide Sovereign weeps into the soup.',
    fear: 'An empty pantry. Has nightmares where the barrels echo.',
    bio: 'Ran the smallest restaurant in Port Brindle: one table, one stool, three-month waiting list. It burned down. Not his fault. Mostly.',
    ability: 'hot_pan_volley', tree: 'tree_pim', stats: { str: 3, agi: 5, grit: 4, wit: 7 }, maxHp: 80, traits: ['cook', 'jittery'],
    baseLoyalty: 55, voice: 'v_small',
    barks: { hire: 'I-I can cook! I can also panic, but cooking first!', hurt: 'Not the hands! I need the hands!', win: 'Victory stew! Everyone wash up!', storm: 'The soup is sideways! THE SOUP IS SIDEWAYS!', idle: ['Needs more salt. Everything needs more salt.', 'Who keeps eating the pickled eggs?'] },
  },
  {
    id: 'gorrumble', name: 'Gorrumble Oakbelly', title: 'the Quiet Keel', race: 'giant', job: 'shipwright', role: 'tank',
    look: look({ race: 'giant', height: 2.5, build: 1.5, head: 0.85, arms: 1.25, legs: 0.85, shoulders: 1.5, skin: '#b9906b', hair: 'topknot', hairColor: '#3b3530', beard: 'braided', eyes: 'sleepy', outfit: 'harness', colors: ['#6b4a2e', '#3c5a3a', '#c8a050'], hat: 'none', weapon: 'anchor' }),
    personality: 'Gentle, slow-spoken, counts to ten before every sentence. Carves tiny animals from driftwood.',
    dream: 'Build a ship big enough that he can stand up straight below deck.',
    fear: 'Small dark rooms. Was trapped in a collapsed mine for nine days.',
    bio: 'Exiled from the giant quarries for refusing to break a mountain that had "a kind face". Repairs hulls with his bare hands.',
    ability: 'mast_sweep', tree: 'tree_gorrumble', stats: { str: 9, agi: 2, grit: 9, wit: 4 }, maxHp: 260, traits: ['giant', 'carpenter'],
    baseLoyalty: 60, voice: 'v_big',
    barks: { hire: '...I will carry things. And people. Gently.', hurt: 'Oof. That one... I felt.', win: 'Good. Now we fix what we broke.', storm: 'The ship is singing. She is scared too.', idle: ['This plank is unhappy.', 'I made you a little crab. Out of wood. He is called Lumber.'] },
  },
  {
    id: 'shellby', name: 'Shellby Quay', title: 'Harpoon Tongue', race: 'gillfolk', job: 'gunner', role: 'ranged',
    look: look({ race: 'gillfolk', height: 1.12, build: 0.85, head: 0.95, arms: 1.25, legs: 1.15, skin: '#5fa8b0', hair: 'none', eyes: 'sharp', outfit: 'vest', colors: ['#2e4a5c', '#d9c49a', '#e07a3a'], hat: 'bandana', weapon: 'harpoon', extra: { fins: true, gills: true } }),
    personality: 'Sarcastic, sharp, secretly sentimental. Rates everyone\'s aim out of ten. Nobody gets above a six.',
    dream: 'Find Sunken Lirr, the drowned city where her mother sang the tide in.',
    fear: 'Drying out. Keeps a bucket of seawater by her hammock "for emergencies".',
    bio: 'Former harpooner on a whaling fleet she sank herself, one ship at a time, after they hunted a friend.',
    ability: 'tideshot', tree: 'tree_shellby', stats: { str: 5, agi: 8, grit: 5, wit: 6 }, maxHp: 95, traits: ['swimmer', 'sharpshooter'],
    baseLoyalty: 40, voice: 'v_mid',
    barks: { hire: 'Fine. But I get the hammock nearest the water barrel.', hurt: 'Rude!', win: 'Four out of ten. Messy. I\'ll take it.', storm: 'Finally, some decent weather.', idle: ['Your knots are a crime.', 'Smell that? Reef ahead. Or Bristlebarr.'] },
  },
  {
    id: 'bristlebarr', name: 'Bristlebarr', title: 'Sir (Not Yet)', race: 'beastkin', job: 'boatswain', role: 'bruiser',
    look: look({ race: 'beastkin', height: 1.2, build: 1.55, head: 1.15, arms: 1.1, legs: 0.8, shoulders: 1.35, skin: '#7a5a44', hair: 'mohawk', hairColor: '#2a2320', eyes: 'beady', outfit: 'armor', colors: ['#8c8f96', '#6b2b2b', '#d4b25a'], hat: 'none', weapon: 'fists', extra: { tusks: true, snout: 'boar', ears: 'boar', tail: 'curl' } }),
    personality: 'Loud, honourable, cries at weddings and sunsets and also sometimes lunch.',
    dream: 'To be knighted. By anyone. He has a speech prepared.',
    fear: 'Thunder. He will deny this while hiding in a barrel.',
    bio: 'Bodyguard to a duke who turned out to be a smuggler. Bristlebarr turned him in, lost his job, kept his honour.',
    ability: 'tusk_rush', tree: 'tree_bristlebarr', stats: { str: 8, agi: 4, grit: 7, wit: 3 }, maxHp: 150, traits: ['brawler', 'honourable'],
    baseLoyalty: 70, voice: 'v_big',
    barks: { hire: 'You will not regret this! I will regret nothing on your behalf!', hurt: 'A FLESH WOUND! A loud one!', win: 'For HONOUR! And snacks!', storm: '(muffled, from inside a barrel) I am guarding this barrel.', idle: ['Captain. If you ever need knighting someone, I am available.', 'I polished the cannons. Twice. Emotionally.'] },
  },
  {
    id: 'kestrel', name: 'Kestrel Vey', title: 'the Last Feather', race: 'skyborn', job: 'lookout', role: 'skirmisher',
    look: look({ race: 'skyborn', height: 1.25, build: 0.7, head: 0.9, arms: 1.1, legs: 1.2, skin: '#efdcc7', hair: 'long', hairColor: '#e9e4f2', eyes: 'sleepy', outfit: 'robe', colors: ['#e8e1d0', '#3f4f7a', '#9c5bd1'], hat: 'hood', weapon: 'knives', extra: { wings: 'feather' } }),
    personality: 'Aloof poet. Speaks in half-finished verses. Laughs, rarely, like a bell.',
    dream: 'Fly over the Wall of Weather and see what the storms are hiding.',
    fear: 'Cages. Doors that lock from the outside.',
    bio: 'Escaped a collector\'s menagerie as a child by learning to pick locks with a feather quill. Has not stopped moving since.',
    ability: 'updraft', tree: 'tree_kestrel', stats: { str: 4, agi: 9, grit: 3, wit: 7 }, maxHp: 75, traits: ['flier', 'scout'],
    baseLoyalty: 35, voice: 'v_mid',
    barks: { hire: 'A small ship. A big sky. ...Acceptable.', hurt: 'Feathers... everywhere...', win: 'The wind took a side.', storm: 'Listen. The sky is arguing with itself.', idle: ['Sail on the horizon. Or a whale. Or my imagination.', 'The gulls are gossiping about you, Captain.'] },
  },
  {
    id: 'tinny', name: 'Tinny', title: 'Unit K-7, Ship\'s Doctor', race: 'cogborn', job: 'doctor', role: 'healer',
    look: look({ race: 'cogborn', height: 0.85, build: 1.3, head: 1.2, arms: 1.15, legs: 0.6, skin: '#b5893b', eyes: 'visor', outfit: 'plates', colors: ['#c8a050', '#e9e4d8', '#c23b2e'], hat: 'none', weapon: 'wrench', extra: { antenna: true, screenFace: true } }),
    personality: 'Polite, literal, endlessly curious. Takes notes on every joke it hears and rates them.',
    dream: 'Tell a joke that makes someone laugh so hard they fall over. Correctly.',
    fear: 'Rust. Keeps three oil cans and a tiny umbrella.',
    bio: 'Found switched off in a sunken clinic with a full medical library in its head and no memory of who built it.',
    ability: 'patch_protocol', tree: 'tree_tinny', stats: { str: 4, agi: 4, grit: 6, wit: 9 }, maxHp: 110, traits: ['medic', 'machine'],
    baseLoyalty: 65, voice: 'v_robot',
    barks: { hire: 'Hello. I will keep you alive. That is my whole personality. Ha. Ha. (Was that a joke?)', hurt: 'Structural integrity: complaining.', win: 'Casualties: zero. Morale: high. Joke: pending.', storm: 'Please hold my umbrella while I panic.', idle: ['Why did the barnacle cross the hull? ...I have not finished this one.', 'Your heart rate is elevated, Captain. Are you in love or in danger?'] },
  },
  {
    id: 'mags', name: 'Mags Rattigan', title: 'Sticky Paws', race: 'beastkin', job: 'quartermaster', role: 'rogue',
    look: look({ race: 'beastkin', height: 0.8, build: 1.1, head: 1.3, arms: 1.0, legs: 0.75, skin: '#6f6a6e', hair: 'pony', hairColor: '#2b2b30', eyes: 'sharp', outfit: 'vest', colors: ['#3a3f55', '#b0353a', '#e3c35a'], hat: 'cap', weapon: 'knives', extra: { snout: 'raccoon', ears: 'round', tail: 'ringed' } }),
    personality: 'Greedy, fast-talking, soft-hearted. Steals things and then gives them to children.',
    dream: 'Own a bank. Then rob it. Then return the money with interest, anonymously.',
    fear: 'Being poor again. Counts the coins in her pockets when nervous.',
    bio: 'Grew up in the gutters of Port Brindle running a "lost and found" for items nobody had lost yet.',
    ability: 'pickpocket_flurry', tree: 'tree_mags', stats: { str: 4, agi: 8, grit: 4, wit: 8 }, maxHp: 85, traits: ['thief', 'haggler'],
    baseLoyalty: 30, voice: 'v_small',
    barks: { hire: 'I come with a ten percent fee. Joking. Fifteen.', hurt: 'Oi! That coat was stolen fair and square!', win: 'Check their pockets! Respectfully! Quickly!', storm: 'Tie down the gold first! People can hold on themselves!', idle: ['Found this. Don\'t ask where.', 'Captain, your wallet is very trusting.'] },
  },
  {
    id: 'noor', name: '"Long" Noor Hatcher', title: 'One Shot Noor', race: 'human', job: 'navigator', role: 'ranged',
    look: look({ race: 'human', height: 1.3, build: 0.7, head: 0.85, arms: 1.15, legs: 1.3, skin: '#9a6a47', hair: 'braids', hairColor: '#1d1612', eyes: 'sharp', outfit: 'captainCoat', colors: ['#3d5a4a', '#c9b48a', '#8a2f2f'], hat: 'strawWide', weapon: 'musket', extra: { eyepatch: true } }),
    personality: 'Dry, patient, unbothered. Takes one shot and then a nap.',
    dream: 'Chart the whole Wide Brine, every rock, and name the last island after her grandmother.',
    fear: 'Deep water. Will not look over the rail. Navigates by the stars instead.',
    bio: 'A cartographer who learned marksmanship because people kept stealing her maps. The patch is for squinting. Probably.',
    ability: 'long_shot', tree: 'tree_noor', stats: { str: 4, agi: 7, grit: 5, wit: 8 }, maxHp: 90, traits: ['navigator', 'sniper'],
    baseLoyalty: 50, voice: 'v_mid',
    barks: { hire: 'You need a map. I am a map with a gun.', hurt: 'Hm. That will scar.', win: 'Noted. Moving on.', storm: 'Don\'t look down. Don\'t look down.', idle: ['Two degrees north. No, the other north.', 'Island ahead. Unnamed. Mine now.'] },
  },
];

export const STARTER_IDS = CREW_POOL.map((c) => c.id);
