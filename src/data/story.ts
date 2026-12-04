// Hand-written story text. {cap} = captain name, {ship} = ship name. Speakers: wake, cap, dumpling, ledger, rook, hesper, narrator, crew ids.
import type { Script, DialogueLine } from './types';

export const SPEAKERS: Record<string, { name: string; color: string }> = {
  wake: { name: 'Grandpa Wake', color: '#e7c46a' }, cap: { name: '{cap}', color: '#f2e6cf' },
  dumpling: { name: 'Dumpling', color: '#f4a3a8' }, ledger: { name: 'The Ledger King', color: '#b9a6ff' },
  rook: { name: 'Capt. Rook Marrowby', color: '#d9a441' }, hesper: { name: 'Lt. Hesper Vane', color: '#8cc0ff' },
  narrator: { name: '', color: '#d8cbb0' }, crowd: { name: 'Crowd', color: '#cbbd9e' }, merchant: { name: 'Merchant', color: '#e0b080' },
};
const L = (who: string, text: string, extra: Partial<DialogueLine> = {}): DialogueLine => ({ who, text, ...extra });

// ---------------- Prologue: Mercy Rock ----------------
export const INTRO: Script = { id: 'intro', lines: [
  L('narrator', 'Forty years ago, one pirate owned the Wide Brine. Every flag bowed to his. Every storm stepped aside.'),
  L('narrator', 'Then, one morning, he gave the crown back to the sea, sailed to the smallest rock he could find, and planted turnips.'),
  L('narrator', 'Nobody knows why. Plenty of people came to ask. Most of them are still swimming home.'),
  L('wake', '...third one this month. You lot keep washing up like driftwood with opinions.', { anim: 'sit_idle' }),
  L('cap', 'You\'re him. Ambrose Greywake. The Saltcrown.'),
  L('wake', 'I\'m a retired turnip enthusiast with a bad knee. The Saltcrown was a younger, stupider man. Sit down, you\'re blocking my sun.', { anim: 'wave_off' }),
  L('cap', 'I want to be Pirate King.', { choices: [
    { text: '"Teach me how you did it."', set: { introTone: 'earnest' } },
    { text: '"I\'m going to take your title."', set: { introTone: 'bold' } },
    { text: '"I heard you have pickled eggs."', set: { introTone: 'funny' } },
  ] }),
  L('wake', '...Hah. Hahah. HAAH!', { anim: 'laugh', sfx: 'laugh' }),
  L('wake', 'Fine. Fine! Tell you what, sprout. Land one honest hit on me before sunset, and I\'ll teach you something worth knowing.', { anim: 'stand' }),
  L('wake', 'Miss, and you row home. Deal?', { choices: [{ text: 'Deal.' }, { text: 'Deal. (Crack knuckles dramatically.)', set: { knuckles: true } }] }),
] };

export interface TutorialBeat {
  id: string; goal: 'move' | 'attack' | 'dodge' | 'block' | 'stamina' | 'energy' | 'card' | 'environment' | 'target' | 'companion' | 'retreat' | 'none';
  intro: DialogueLine[]; success: DialogueLine[]; nag: string[]; hint: string; // hint is shown with input glyphs, e.g. 'Move: {move}'
}
export const TUTORIAL: TutorialBeat[] = [
  { id: 'move', goal: 'move', hint: '{move} or {click} the ground to move', intro: [L('wake', 'First, walk to me. Like a person. Not like a crab with a secret.')], success: [L('wake', 'Good. Feet work. That\'s more than the last one.')], nag: ['Any time now.', 'I\'m old, sprout. I could die of waiting.'] },
  { id: 'attack', goal: 'attack', hint: '{attack} on Grandpa Wake to attack. Your crew fight on their own — you choose the moments.', intro: [L('wake', 'Now hit me. Go on. I\'m right here. I\'m very old.')], success: [L('wake', 'Ooh, a tickle! Again! You fight like you mean it, at least.')], nag: ['I\'ve been hit harder by weather.', 'Swing, sprout.'] },
  { id: 'dodge', goal: 'dodge', hint: 'When he winds up (red glint), press {dodge} to dodge', intro: [L('wake', 'My turn. When an old man winds up like this...', { anim: 'windup' }), L('wake', '...you MOVE.')], success: [L('wake', 'There it is! Never stand where a punch is going to be.')], nag: ['Watch the shoulders, not the fist!', 'Red glint means dodge. Write it on your hand.'] },
  { id: 'block', goal: 'block', hint: 'Hold {block} to block a fast flurry', intro: [L('wake', 'You can\'t dodge everything. Some days the sea just hits you. Plant your feet.')], success: [L('wake', 'Rooted like a mast. Good. Hurts less, doesn\'t it?')], nag: ['Hold it! Don\'t flinch!', 'Block, sprout! BLOCK!'] },
  { id: 'stamina', goal: 'stamina', hint: 'Dodging and blocking drain stamina (green bar). Empty = staggered. Back off to recover.', intro: [L('wake', 'Huff, puff. See that? Your stamina is a cup, not a well. Empty it and you fall over in front of everyone.'), L('wake', 'Step back. Breathe. Then come again.')], success: [L('wake', 'Better. Rest is a weapon too. Nobody tells you that.')], nag: ['Breathe!'] },
  { id: 'energy', goal: 'energy', hint: 'Landing hits builds energy (gold bar). Cards cost energy.', intro: [L('wake', 'Feel that buzz in your arms when you land a hit? That\'s energy. The sea pays you back for courage.')], success: [L('wake', 'Full enough. Now spend it.')], nag: ['Hit me more. For energy. And for my back, actually, that one was nice.'] },
  { id: 'card', goal: 'card', hint: 'Play a card with {card1}-{card4}. Try Cutlass Flurry.', intro: [L('wake', 'Every fighter has a few moves that are truly theirs. Show me one.')], success: [L('wake', 'HAH! Now THAT had a name on it!', { anim: 'laugh' })], nag: ['Your cards, sprout. The pretty paper in your hand.'] },
  { id: 'environment', goal: 'environment', hint: 'Pick up the powder barrel with {interact}, then throw it at him. The island fights for whoever pays attention.', intro: [L('wake', 'You\'re small. Fine. Small people use big things. Look around.')], success: [L('wake', 'KAPOW! My eyebrows! I loved those eyebrows!', { anim: 'laugh', sfx: 'explosion' })], nag: ['There\'s a barrel of powder RIGHT THERE.'] },
  { id: 'target', goal: 'target', hint: 'Something is eating your lunch. {attack} it to change target.', intro: [L('narrator', 'Something enormous and woolly crashes out of the bushes and eats your entire lunch. The bag too.', { sfx: 'burp' }), L('dumpling', 'Mbaaaaa.', { sfx: 'burp' }), L('wake', 'Ah. That\'s Dumpling. He\'s a Woolwyrm. Lives on the cliff. Eats boats.')], success: [L('wake', 'You\'ve got his attention. Congratulations. Nobody has ever wanted that.')], nag: ['Him! The sheep! Hit the sheep!'] },
  { id: 'companion', goal: 'companion', hint: 'Dumpling likes you now (you have food). Hold {wheel} for commands — try Attack on Grandpa Wake.', intro: [L('narrator', 'Dumpling sniffs your coat pocket. Finds a pickled egg. Eats it. Looks at you like you invented the moon.'), L('wake', 'Oh no. He\'s imprinted. You\'re his now. Or he\'s yours. With woolwyrms it\'s hard to tell.'), L('wake', 'Well? Tell him what to do.')], success: [L('wake', 'Big Belch! Ha! He hasn\'t done that since the lighthouse incident!', { anim: 'laugh' })], nag: ['Command the sheep, sprout.'] },
  { id: 'retreat', goal: 'retreat', hint: 'Hold {retreat} to retreat to the boat. Knowing when to run is a skill.', intro: [L('wake', 'Alright.', { anim: 'serious' }), L('narrator', 'The wind stops. The sea goes flat as a plate. Every gull on the island goes silent.', { sfx: 'stinger_dark' }), L('wake', 'You landed your hit. So here\'s your lesson, for free.'), L('wake', 'Some fights, you cannot win. Not yet. The first thing a king learns is when to RUN.', { anim: 'tidefist_charge' })], success: [L('wake', '...Good. Good. I learned that one last. It cost me everything.', { anim: 'calm' })], nag: ['RUN, sprout!'] },
];

export const AFTER_TUTORIAL: Script = { id: 'after_tutorial', lines: [
  L('wake', 'You hit me. With a barrel, a sheep and a lot of yelling, but you hit me.', { anim: 'sit_idle' }),
  L('wake', 'Here. My old compass. It doesn\'t point north. It points at whatever you want most.', { sfx: 'chest_open' }),
  L('cap', 'It\'s pointing at... your pickled eggs.'),
  L('wake', 'Then you\'re hungry, not ambitious. Give it time. Want something bigger and it\'ll swing around.'),
  L('narrator', 'Down at the cove, a tiny boat bumps against the rocks. Three strangers wave from it, arguing about who should wave first.'),
  L('wake', 'Your crew, I assume? They look terrible. Perfect. Every good crew starts terrible.'),
  L('wake', 'Go to Port Brindle. Get a real ship. Get a real bounty. Come back when the Bluecoats have a poster of your face, and we\'ll talk about crowns.'),
  L('wake', 'And sprout... the man on the big stone in your dreams? Don\'t owe him anything you can\'t pay.', { choices: [{ text: '"What man on the stone?"', set: { askedLedger: true } }, { text: 'Nod like you understand.' }] }),
  L('wake', 'Zzzz...', { anim: 'sleep' }),
] };

// ---------------- The Ledger King (death / rewind) ----------------
export const LEDGER_LINES = {
  firstDeath: [
    L('ledger', 'Ah. A new page.', { sfx: 'stinger_dark' }),
    L('ledger', 'You died owing me nothing. How rare. How dull. Let us fix that.'),
    L('ledger', 'Choose a page of your little story. I will tear you back to it. Everything after the tear... is mine.'),
  ],
  death: [
    L('ledger', 'Again, captain? The sea is generous. I am merely punctual.'),
    L('ledger', 'Every debt is paid. Every page can be torn. Choose.'),
  ],
  tornWarning: L('ledger', 'That page is already torn. I will take the frayed edge as interest.'),
  repaired: L('ledger', 'Stitched. Ugly. It will hold... once.'),
  noPages: [
    L('ledger', 'No pages left? Then this story ends, and a new one begins. I do so love beginnings. They are full of debts.'),
  ],
};

// ---------------- Rival & marines ----------------
export const ROOK_INTRO: Script = { id: 'rook_intro', lines: [
  L('rook', 'Well, well! A dinghy with delusions! What a darling little boat. I shall hang it on my wall.', { anim: 'pose' }),
  L('rook', 'Captain Rook Marrowby, the Gilded Gull, bounty eighteen thousand. You may applaud.'),
  L('cap', '...', { choices: [{ text: '(Applaud sarcastically.)', set: { rookMock: true } }, { text: '"Your boat is very shiny."', set: { rookFlatter: true } }, { text: '"Prepare to be boarded."' }] }),
  L('rook', 'Shiny! Yes! Thank you! It\'s all stolen! Now hand over everything that glitters and I\'ll only sink you a little.'),
] };
export const ROOK_DEFEAT: Script = { id: 'rook_defeat', lines: [
  L('rook', 'My hat! My beautiful... you\'ve bent the feather. You absolute barnacle.'),
  L('rook', 'Fine! Take the Magpie! She never loved me anyway. Nobody loves a gull.'),
  L('rook', 'This isn\'t over! I have a VERY good memory for faces and an even better one for grudges!', { sfx: 'splash_big' }),
] };
export const HESPER_STOP: Script = { id: 'hesper_stop', lines: [
  L('hesper', 'Heave to! By order of the Azure Admiralty, this vessel will be inspected.'),
  L('hesper', 'Bounty of... hm. Not enough to bother with, frankly. Yet.', { choices: [
    { text: 'Let them inspect. (Lose contraband.)', set: { hesperPeace: true } },
    { text: 'Bribe: 100 G', effect: 'bribe100' },
    { text: 'Run for it.', effect: 'flee' },
    { text: 'Fight.', effect: 'fight' },
  ] }),
] };

// ---------------- Crew banter (sailing, random) ----------------
export const BANTER: [string, string, string, string][] = [
  // [speakerA, lineA, speakerB, lineB]
  ['pim', 'Gorrumble, could you not stand on the galley? The soup keeps tidal-waving.', 'gorrumble', '...I am only standing on it a little.'],
  ['shellby', 'Bristlebarr, that\'s the fourth time you\'ve saluted a seagull.', 'bristlebarr', 'He had the bearing of an officer!'],
  ['tinny', 'Kestrel, why did the cloud cross the sky?', 'kestrel', '...Because the wind told it a better story.'],
  ['mags', 'Noor, if I steal your map, is it still your map?', 'noor', 'If you steal my map I will shoot your hat.'],
  ['tinny', 'Captain, I have rated the crew\'s jokes. Pim: two. Mags: four. You: pending.', 'cap', 'Pending?'],
  ['gorrumble', 'Pim. I made you a wooden spoon. It is very big.', 'pim', 'It\'s... a canoe, Gorrumble. But thank you. I love it.'],
  ['bristlebarr', 'If I am ever knighted, Shellby, you may be my squire.', 'shellby', 'I would rather be keelhauled. Gently.'],
  ['kestrel', 'Noor. You never look over the rail.', 'noor', 'The sea looks back. I don\'t like what it sees.'],
  ['mags', 'Who keeps hiding pickled eggs in the cannon?', 'pim', 'That\'s where they keep best! Cool, dark, explosive!'],
  ['shellby', 'Tinny, you\'re dripping oil on my harpoon.', 'tinny', 'Apologies. I am nervous. I am also leaking. Those may be related.'],
];
