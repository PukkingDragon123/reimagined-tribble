// Islands on foot: who lives where, what they do all day, what they say. Content only (LAND reads it in src/land).
// Speakers + street-fight foes are registered into the shared tables at import (SPEAKERS, FOES): data, not code.
import type { CharLook, DialogueLine, RaceId } from './types';
import { SPEAKERS } from './story';
import { FOES, type FoeDef } from './encounters';
import { ITEMS } from './items';

// ------------------------------------------------------------------------------------------------ types
/** a named place on an island (resolved by src/land/sites.ts: island anchors first, fallback layout second) */
export type SiteId = string;
/** what an NPC does between two hours (24 h clock, wraps past midnight) */
export interface RoutineStep { from: number; to: number; at: SiteId; anim?: string; wander?: number; face?: SiteId }
export type HaggleTactic = 'flatter' | 'bluff' | 'lowball' | 'charm' | 'threaten';
export interface HaggleProfile {
  /** 0 soft .. 1 skinflint: base resistance */
  greed: number;
  /** tactics that work twice as well / backfire */
  likes: HaggleTactic[]; hates: HaggleTactic[];
  /** what they say when it works / fails / they've had enough */
  win: string[]; lose: string[]; done: string;
}
/** a conversation topic: lines, then an optional action (src/land/talk.ts dispatches it) */
export interface Topic {
  label: string;
  lines?: DialogueLine[];
  /** 'shop:<id>' 'deals' 'recruit' 'fight:<foeId>' 'wit:<npc>' 'gift:<item>:<qty>' 'pay:<gold>' 'heal' 'rest:<hour>:<price>' 'save' 'sail' 'flag:<k>' */
  do?: string;
  /** shown only when: 'day' 'night' 'flag:<k>' '!flag:<k>' 'bounty>=<n>' 'gold>=<n>' 'crew:<id>' '!crew:<id>' */
  if?: string;
  /** once per run (flag talk:<npc>:<index>) */
  once?: boolean;
  /** leave the conversation after this topic */
  end?: boolean;
}
export interface NpcDef {
  id: string; name: string; title?: string; island: string;
  /** dialogue speaker colour */
  color: string;
  look: { seed: number; race?: RaceId; patch?: Partial<CharLook> } | { preset: string } | { crew: string };
  personality: string;
  role: 'keeper' | 'barkeep' | 'official' | 'townsfolk' | 'tough' | 'kid' | 'busker' | 'guard' | 'elder';
  shop?: string;
  routine: RoutineStep[];
  barks: { day?: string[]; night?: string[]; near?: string[]; rain?: string[] };
  greet: DialogueLine[];
  topics: Topic[];
  haggle?: HaggleProfile;
  /** street-fight foe id (TOWN_FOES) when provoked */
  foe?: string;
  /** never leaves this spot (hut porch, counter) */
  fixed?: boolean;
}

const L = (who: string, text: string, extra: Partial<DialogueLine> = {}): DialogueLine => ({ who, text, ...extra });

// ------------------------------------------------------------------------------------------------ Mercy Rock
const WAKE: NpcDef = {
  id: 'wake', name: 'Grandpa Wake', title: 'the Last Saltcrown', island: 'mercy_rock', color: '#e7c46a',
  look: { preset: 'grandpa' }, personality: 'lazy', role: 'elder', fixed: true,
  routine: [{ from: 6, to: 21, at: 'porch', anim: 'sit_idle', face: 'dock' }, { from: 21, to: 6, at: 'porch', anim: 'sleep', face: 'dock' }],
  barks: {
    day: ['Mind the turnips, sprout. They bruise like tax collectors.', 'Hnnk. Wasn\'t asleep. Was listening to the tide.', 'Pickled egg weather, this.'],
    night: ['Zzz... no, Rook, the crown goes on your HEAD... zzz', 'Mmf. Lighthouse\'s on. Good. Sea likes a lamp.'],
    near: ['There\'s my sprout.', 'Back for advice or for eggs?', 'You\'re walking like a captain. Badly. But like one.'],
  },
  greet: [L('wake', 'Ah. Sprout. Sit, sit. Not on the cat. There is no cat. Sit anyway.', { mood: 'smile', anim: 'wave' })],
  topics: [
    { label: 'Any advice, Grandpa?', lines: [
      L('wake', 'Advice. Right. Three rules of the sea, sprout.', { mood: 'think' }),
      L('wake', 'One: never fight a man who has nothing to lose. Two: never fight a woman who has a cannon.', { mood: 'serious' }),
      L('wake', 'Three: the third rule is...', { mood: 'sleepy' }),
      L('wake', 'Zzzz...', { mood: 'sleepy', anim: 'sleep', wait: 1.6 }),
      L('wake', 'HNK. Three: always know where your boat is. Ha! Good rule. Write it on something.', { mood: 'happy', anim: 'laugh' }),
    ] },
    { label: 'Tell me about the Saltcrown.', lines: [
      L('wake', '...', { mood: 'serious', wait: 1.2 }),
      L('wake', 'The Saltcrown isn\'t gold, sprout. It\'s a promise you make to the sea. That you\'ll be free, and you\'ll let others be.', { mood: 'serious', anim: 'serious' }),
      L('wake', 'I wore it forty years. Then I put it down. Some promises get heavy when the people you made them with are gone.', { mood: 'sad' }),
      L('wake', 'Anyway! Egg?', { mood: 'happy', anim: 'laugh' }),
    ], do: 'flag:heard_saltcrown' },
    { label: 'Got a pickled egg?', if: '!flag:egg_today', lines: [
      L('wake', 'Does a gull steal chips? Here. Two. One for you, one for the woolly menace.', { mood: 'grin', anim: 'pick_up' }),
    ], do: 'gift:pickled_eggs:2' },
    { label: 'Patch the crew up?', lines: [
      L('wake', 'Bandages are in the jar marked BISCUITS. Biscuits are in the jar marked BANDAGES. Don\'t ask.', { mood: 'smile' }),
      L('wake', 'There. Good as new. Newer. You\'ll creak less than me, at least.', { mood: 'happy' }),
    ], do: 'heal' },
    { label: 'Who is the Ledger King?', if: 'flag:heard_saltcrown', lines: [
      L('wake', 'Old fellow up on the big stone. Writes everything down. Every debt. Every death.', { mood: 'think' }),
      L('wake', 'He tore a page for me once. Just once. I still don\'t know if it was a kindness.', { mood: 'sad' }),
    ] },
    { label: 'Goodbye, Grandpa.', end: true, lines: [L('wake', 'Bring back stories. And eggs. Mostly stories.', { mood: 'smile', anim: 'wave' })] },
  ],
};

// ------------------------------------------------------------------------------------------------ Port Brindle: keepers
const GULLET: NpcDef = {
  id: 'gullet', name: 'Mother Gullet', title: 'keeper of the Laughing Rib', island: 'port_brindle', color: '#e09a6a',
  look: { seed: 4041, race: 'giant', patch: { height: 2.25, build: 1.65, belly: 0.7, hair: 'bun', hairColor: '#7a4b2a', outfit: 'cookApron', colors: ['#f4efe4', '#6b2b2b', '#c8a050'], hat: 'none', beard: 'none', eyes: 'sleepy' } },
  personality: 'proud', role: 'barkeep', shop: 'tavern', fixed: true,
  routine: [{ from: 0, to: 24, at: 'bar', anim: 'idle', face: 'tavern' }],
  barks: {
    day: ['Tables are for drinking, not dying. Dying\'s round the back.', 'Who ordered the grog with a fish in it? It\'s free. The fish is.'],
    night: ['LAST ORDERS! ...Ha! There\'s never last orders.', 'Somebody sing! Not you, Fennick.', 'If you break it, you\'re it. That\'s the rule. You\'re the new chair.'],
    near: ['Sit down before you fall down, captain.', 'You look thirsty. Or poor. Either way, sit.'],
  },
  greet: [L('gullet', 'Welcome to the Laughing Rib, love. Old Brindle died laughing and we\'ve been keeping it up ever since.', { mood: 'grin' })],
  topics: [
    { label: 'Pour me something.', do: 'shop:tavern' },
    { label: 'Anyone looking for a ship?', do: 'recruit', lines: [L('gullet', 'Always someone. The good ones sit near the window. The great ones sit near the door.', { mood: 'think' })] },
    { label: 'Rent a room until evening.', if: 'day', do: 'rest:19:5', lines: [L('gullet', 'Five gold. Sheets are clean. Mostly. Shout if the bed shouts back.', { mood: 'smile' })] },
    { label: 'Rent a room until morning.', if: 'night', do: 'rest:8:5', lines: [L('gullet', 'Off you go. Breakfast is whatever survives the night.', { mood: 'smile' })] },
    { label: 'What\'s the news?', lines: [
      L('gullet', 'The Gilded Gull was in last week. Paid for every round with a speech about himself.', { mood: 'grin' }),
      L('gullet', 'Bluecoats are counting ribs again. Say the town\'s a hazard. Town says the Bluecoats are.', { mood: 'think' }),
    ] },
    { label: 'Goodbye.', end: true },
  ],
  haggle: { greed: 0.35, likes: ['charm', 'flatter'], hates: ['threaten'], win: ['Ha! Fine. For the smile.', 'You remind me of my third husband. Have it cheap.'], lose: ['Nice try, love. Price is the price.', 'I\'ve been haggled by sea-giants. Sit down.'], done: 'Enough. You\'ll haggle me out of my own apron.' },
};
const FENNICK: NpcDef = {
  id: 'fennick', name: 'Fennick Blight', title: 'Harbourmaster (Certified)', island: 'port_brindle', color: '#c8b070',
  look: { seed: 7713, race: 'cogborn', patch: { height: 0.95, build: 0.9, colors: ['#c8a050', '#2e4a5c', '#e3c35a'] } },
  personality: 'robot', role: 'official', fixed: true,
  routine: [{ from: 6, to: 21, at: 'board', anim: 'idle', face: 'board' }, { from: 21, to: 6, at: 'tavern', wander: 2, anim: 'sit_idle' }],
  barks: {
    day: ['STAMP. Received. STAMP. Acknowledged. STAMP. Stamped.', 'Docking fees are charged per rib. There are forty-one ribs.', 'Form 9-B: Application to Complain. Please complete in triplicate.'],
    night: ['Off duty. I am merely a lamp post with opinions.', 'Even my stamp is tired.'],
    near: ['Captain. You are standing in a queue of one. Please proceed.'],
  },
  greet: [L('fennick', 'Harbourmaster Fennick Blight. State your business. Then state it again, slower, for the record.', { mood: 'neutral', sfx: 'stamp' })],
  topics: [
    { label: 'Show me the deals board.', do: 'deals' },
    { label: 'What are these ribs?', lines: [
      L('fennick', 'Brindle. A sea-giant. Laughed himself to death at a joke nobody remembers. We built the town inside him.', { mood: 'neutral' }),
      L('fennick', 'Records show the joke was "a bishop, a crab and a mermaid walk into a lighthouse". The rest of the page is water-damaged.', { mood: 'think' }),
    ] },
    { label: 'Any trouble in town?', lines: [
      L('fennick', 'The Brine Boys loiter outside the Laughing Rib after dark. Unlicensed loitering. I have filed eleven complaints.', { mood: 'angry' }),
      L('fennick', 'If someone were to... discourage them, the Harbour would not file a complaint about it. Off the record. STAMP.', { mood: 'wink', sfx: 'stamp' }),
    ] },
    { label: 'Goodbye.', end: true },
  ],
};
const DIMSY: NpcDef = {
  id: 'dimsy', name: 'Dimsy Pocket', title: 'Provisions & Pickles', island: 'port_brindle', color: '#7ec8a9',
  look: { seed: 2290, race: 'gillfolk', patch: { height: 0.68, build: 1.55, belly: 0.9, head: 1.3, outfit: 'cookApron', colors: ['#f4efe4', '#3d5a4a', '#e3c35a'], hat: 'strawWide' } },
  personality: 'hyper', role: 'keeper', shop: 'provisions',
  routine: [{ from: 6, to: 20, at: 'stall:provisions', face: 'plaza' }, { from: 20, to: 23, at: 'tavern', wander: 3 }, { from: 23, to: 6, at: 'homes', anim: 'idle' }],
  barks: {
    day: ['FRESH FISH! Fresh-ish fish! Fish!', 'Hardtack! Lasts a year! Or a tooth, whichever goes first!', 'Sunfruit! Prevents scurvy AND sadness!'],
    night: ['Shop\'s shut! Fish are sleeping! Shh!'],
    near: ['Hungry? You look hungry. Everyone looks hungry to me. Occupational hazard.'],
  },
  greet: [L('dimsy', 'Welcome welcome WELCOME! Provisions for the voyage? Pickles for the soul? I have both! Same jar!', { mood: 'happy', anim: 'wave' })],
  topics: [{ label: 'Show me your stock.', do: 'shop:provisions' }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.25, likes: ['flatter', 'charm'], hates: ['lowball'], win: ['Oh you! Fine, fine, a little off!', 'Nobody\'s ever called my pickles brave before.'], lose: ['Ooh, no no no, my margins are thinner than my fins!'], done: 'I have to stop haggling or I\'ll be PAYING you!' },
};
const BRASK: NpcDef = {
  id: 'brask', name: 'Brask Ironwhistle', title: 'Arms & Armour', island: 'port_brindle', color: '#c86a4a',
  look: { seed: 5150, race: 'beastkin', patch: { build: 1.5, height: 1.1, outfit: 'harness', colors: ['#4a3a2a', '#8c8f96', '#c8792e'], extra: { snout: 'boar', ears: 'boar', tail: 'curl', tusks: true, scars: 2 } } },
  personality: 'serious', role: 'keeper', shop: 'weapons', foe: 'brask_smith',
  routine: [{ from: 7, to: 19, at: 'stall:weapons', anim: 'repair', face: 'plaza' }, { from: 19, to: 24, at: 'tavern', wander: 2 }, { from: 0, to: 7, at: 'homes' }],
  barks: {
    day: ['Steel doesn\'t lie. People do. Buy steel.', 'Hnf. Another sword with a name. Swords don\'t need names.'],
    night: ['Forge is cold. Brask is not. Brask is at the bar.'],
    near: ['You hold that cutlass like a soup spoon.'],
  },
  greet: [L('brask', 'Brask. Arms. Armour. No refunds. If it breaks, you swung it wrong.', { mood: 'serious' })],
  topics: [
    { label: 'Show me your steel.', do: 'shop:weapons' },
    { label: 'Your tusks are crooked.', lines: [L('brask', '...Say that again. Outside. Now.', { mood: 'angry', anim: 'flex' })], do: 'fight:brask_smith', end: true },
    { label: 'Goodbye.', end: true },
  ],
  haggle: { greed: 0.7, likes: ['threaten', 'bluff'], hates: ['flatter', 'charm'], win: ['Hnf. You\'ve got spine. Take it.', 'Fine. Don\'t tell anyone.'], lose: ['Flattery is for tailors.', 'No.'], done: 'We\'re done talking price. Buy or walk.' },
};
const HADDIE: NpcDef = {
  id: 'haddie', name: 'Haddie Keelhook', title: 'Shipwright', island: 'port_brindle', color: '#d8b070',
  look: { seed: 3307, race: 'human', patch: { height: 1.02, build: 1.1, outfit: 'vest', colors: ['#6b4a2e', '#d9c49a', '#3a5a2a'], hat: 'bandana', hair: 'braids', hairColor: '#b0352a', extra: { peg: true, scars: 1 } } },
  personality: 'cocky', role: 'keeper', shop: 'shipwright',
  routine: [{ from: 6, to: 20, at: 'shipyard', anim: 'repair', face: 'shipyard' }, { from: 20, to: 24, at: 'tavern', wander: 3 }, { from: 0, to: 6, at: 'homes' }],
  barks: {
    day: ['Hold still, you beautiful wreck. Not you. The boat.', 'Who brings a sloop in with THAT many holes? ...Respect.'],
    night: ['If I hear one more creak tonight I\'m caulking the moon.'],
    near: ['That your Biscuit at the pier? She\'s listing. Like my aunt.'],
  },
  greet: [L('haddie', 'Haddie Keelhook. I fix ships, I build ships, I insult ships. All three for the price of two.', { mood: 'grin' })],
  topics: [{ label: 'Fix my ship.', do: 'shop:shipwright' }, { label: 'How did you lose the leg?', lines: [
    L('haddie', 'Bet a shark I could outswim it. Won, technically. It took the leg as a sore loser.', { mood: 'grin' }),
    L('haddie', 'Peg\'s better anyway. Never gets cramp. Floats.', { mood: 'cool' }),
  ] }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.5, likes: ['bluff', 'lowball'], hates: ['flatter'], win: ['Ha! Cheeky. Deal.', 'You\'d make a fine shipwright. Terrible person. Deal.'], lose: ['Timber costs what timber costs, captain.'], done: 'Stop. My hammer hand\'s getting twitchy.' },
};
const MOSS: NpcDef = {
  id: 'moss', name: 'Old Moss', title: 'Beasts & Bait', island: 'port_brindle', color: '#9ad4a0',
  look: { seed: 6602, race: 'skyborn', patch: { outfit: 'robe', colors: ['#3d5a4a', '#d9c49a', '#c8792e'], hair: 'wild', hairColor: '#8a8a8a', extra: { age: 'old', wings: 'feather', feather: '#6e7a5a', featherTip: '#c8b070' } } },
  personality: 'lazy', role: 'keeper', shop: 'animals',
  routine: [{ from: 7, to: 18, at: 'stall:animals', face: 'plaza' }, { from: 18, to: 7, at: 'homes', anim: 'idle' }],
  barks: {
    day: ['Don\'t feed the crabbit. Or do. He\'s not my crabbit anymore. Long story.', 'Bait! Fresh guts! Smells like a wedding!'],
    near: ['That woolwyrm of yours is eating my sign.'],
  },
  greet: [L('moss', 'Mm. Animals. Bait. Opinions about seagulls. What\'ll it be.', { mood: 'sleepy' })],
  topics: [{ label: 'Show me the beasts.', do: 'shop:animals' }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.3, likes: ['charm', 'lowball'], hates: ['threaten'], win: ['Mm. Fine. The crabbit likes you.'], lose: ['Mm. No.'], done: 'Mm. Done.' },
};
const LUCETTE: NpcDef = {
  id: 'lucette', name: 'Lucette Sabledrop', title: 'Tailor to the Discerning', island: 'port_brindle', color: '#d0a0e0',
  look: { seed: 8814, race: 'skyborn', patch: { outfit: 'robe', colors: ['#2f2a3a', '#e8e1d0', '#9a2f4a'], hair: 'long', hairColor: '#1d1612', hat: 'none', extra: { wings: 'feather', feather: '#2a2c3c', featherTip: '#9a2f4a' } } },
  personality: 'aloof', role: 'keeper', shop: 'tailor',
  routine: [{ from: 9, to: 19, at: 'stall:tailor', face: 'plaza' }, { from: 19, to: 23, at: 'tavern', wander: 2 }, { from: 23, to: 9, at: 'homes' }],
  barks: {
    day: ['Darling, no. Whatever that is, no.', 'A captain is a coat with ambitions.'],
    near: ['Is that coat... borrowed? It looks borrowed. From a scarecrow.'],
  },
  greet: [L('lucette', 'Lucette Sabledrop. I dress captains, admirals, and once, regrettably, a mast.', { mood: 'cool' })],
  topics: [{ label: 'Make me look dangerous.', do: 'shop:tailor' }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.6, likes: ['flatter'], hates: ['lowball', 'threaten'], win: ['Flattery. How tiresome. How effective.'], lose: ['Darling, I don\'t do discounts. I do miracles.'], done: 'We are finished discussing money. It\'s vulgar.' },
};
const PIKE: NpcDef = {
  id: 'pike', name: 'Prof. Quillon Pike', title: 'Curiosities', island: 'port_brindle', color: '#b9a6ff',
  look: { seed: 1188, race: 'human', patch: { height: 0.95, build: 0.8, outfit: 'robe', colors: ['#4a6a9a', '#d9c49a', '#7a3f8a'], hair: 'wild', hairColor: '#e9d8a6', beard: 'moustache', extra: { age: 'old' } } },
  personality: 'nervous', role: 'keeper', shop: 'curios',
  routine: [{ from: 8, to: 22, at: 'stall:curios', face: 'plaza' }, { from: 22, to: 8, at: 'homes' }],
  barks: {
    day: ['Genuine! Authentic! Probably not cursed!', 'This compass points to your heart\'s desire. Mine says "lunch". Defective, possibly.'],
    near: ['Ah! A customer! Or a thief! Either way, hello!'],
  },
  greet: [L('pike', 'Professor Quillon Pike, collector of the curious, the cursed and the moderately sticky. Browse! Touch nothing! Buy everything!', { mood: 'surprised' })],
  topics: [{ label: 'What have you got?', do: 'shop:curios' }, { label: 'Know anything about Gull Spit?', lines: [
    L('pike', 'Gull Spit! A sandbar with an X on it. There is ALWAYS an X. I sell maps of it. The maps also have an X.', { mood: 'happy' }),
  ] }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.4, likes: ['bluff', 'flatter'], hates: ['threaten'], win: ['Oh dear. Oh fine. Science thanks you.'], lose: ['No, no, this is a RARE curiosity. Rarely sold. Hence the price.'], done: 'Please, my nerves. No more haggling.' },
};
const JACK: NpcDef = {
  id: 'jack', name: 'Whisper Jack', title: 'No Questions', island: 'port_brindle', color: '#9a9aa8',
  look: { seed: 9931, race: 'beastkin', patch: { outfit: 'rags', colors: ['#2f2a3a', '#3a3a42', '#6b4a2e'], hat: 'hood', extra: { snout: 'raccoon', ears: 'round', tail: 'ringed' } } },
  personality: 'sly', role: 'keeper', shop: 'black',
  routine: [{ from: 21, to: 5, at: 'blackmarket', face: 'blackmarket' }, { from: 5, to: 21, at: 'offstage' }],
  barks: { night: ['Psst. Captain. Buy something you shouldn\'t.', 'Never heard of me. Good. Keep it that way.'], near: ['You didn\'t see me. I didn\'t see you. Let\'s trade.'] },
  greet: [L('jack', 'Shh. Whatever you need, I never had it, and it\'s twice the price.', { mood: 'wink' })],
  topics: [{ label: 'Let\'s trade.', do: 'shop:black' }, { label: 'Goodbye.', end: true }],
  haggle: { greed: 0.55, likes: ['bluff', 'threaten'], hates: ['charm'], win: ['Heh. You\'re one of us. Fine.'], lose: ['Cute. Pay up.'], done: 'Walk away, captain. Quietly.' },
};
const TAMSIN: NpcDef = {
  id: 'tamsin', name: 'Cpl. Tamsin Reed', title: 'Azure Admiralty', island: 'port_brindle', color: '#8cc0ff',
  look: { preset: 'marine2' }, personality: 'guard', role: 'guard', foe: 'brindle_bluecoat',
  routine: [{ from: 6, to: 22, at: 'checkpoint', face: 'dock' }, { from: 22, to: 6, at: 'checkpoint', anim: 'idle', face: 'dock' }],
  barks: { day: ['Move along. Orderly. That\'s it.', 'Weapons stay sheathed in town, by order.'], near: ['Captain. I have my eye on you. Both eyes, in fact.'] },
  greet: [L('tamsin', 'Corporal Reed, Azure Admiralty. Papers? No? Of course not. Pirates never have papers.', { mood: 'serious' })],
  topics: [
    { label: 'Just passing through.', lines: [L('tamsin', 'Pass quicker.', { mood: 'serious' })], end: true },
    { label: 'Ask about Lt. Vane.', lines: [
      L('tamsin', 'Lieutenant Vane is the finest officer in the Shoals. She once arrested a storm. It paid the fine.', { mood: 'cool' }),
    ] },
    { label: 'Insult the Admiralty.', if: 'bounty>=200', lines: [L('tamsin', 'That\'s it. You\'re under arrest! Bluecoats, to me!', { mood: 'angry', anim: 'point' })], do: 'fight:brindle_bluecoat', end: true },
    { label: 'Goodbye.', end: true },
  ],
};
const KNUCKLES: NpcDef = {
  id: 'knuckles', name: 'Knuckles Morrow', title: 'the Brine Boys', island: 'port_brindle', color: '#c87a5a',
  look: { seed: 1717, race: 'giant', patch: { height: 2.2, build: 1.5, outfit: 'harness', colors: ['#3a2a22', '#a3242b', '#8c8f96'], hair: 'mohawk', hairColor: '#b0352a', extra: { scars: 2 } } },
  personality: 'feral', role: 'tough', foe: 'brine_knuckles',
  routine: [{ from: 19, to: 3, at: 'alley', face: 'tavern' }, { from: 3, to: 19, at: 'offstage' }],
  barks: { night: ['Nice coat. Be a shame if it got... punched.', 'Toll\'s twenty gold. The toll is me.'], near: ['Oi. Captain Fancy. C\'mere.'] },
  greet: [L('knuckles', 'Well, well. A captain. Brine Boys collect a toll on this street. Twenty gold or twenty teeth.', { mood: 'grin', anim: 'flex' })],
  topics: [
    { label: 'Pay twenty gold.', if: 'gold>=20', do: 'pay:20', end: true, lines: [L('knuckles', 'Pleasure doing business. Mind the step. There\'s no step. Mind it anyway.', { mood: 'grin' })] },
    { label: 'Make me.', do: 'fight:brine_knuckles', end: true, lines: [L('knuckles', 'BRINE BOYS! We\'ve got a talker!', { mood: 'angry', anim: 'point' })] },
    { label: 'Talk your way out.', do: 'wit:knuckles', end: true },
  ],
};
// small characters that make the place feel lived in
const PIP: NpcDef = {
  id: 'pip', name: 'Pip', title: 'self-declared Pirate King', island: 'port_brindle', color: '#f0c890',
  look: { seed: 333, race: 'human', patch: { height: 0.55, build: 0.8, head: 1.35, outfit: 'rags', colors: ['#c8792e', '#2e4a5c', '#e3c35a'], hat: 'bandana', beard: 'none' } },
  personality: 'hyper', role: 'kid',
  routine: [{ from: 8, to: 19, at: 'plaza', wander: 9 }, { from: 19, to: 8, at: 'offstage' }],
  barks: { day: ['I\'m the PIRATE KING! Bow, peasants!', 'Pod, you\'re the Bluecoats. No, you HAVE to be.', 'When I grow up I\'m gonna punch the sea!'], near: ['Are you a REAL captain? Is that a REAL sword? Can I lick it?'] },
  greet: [L('pip', 'HALT! Who goes there! Say "the Pirate King is great and also tall"!', { mood: 'grin', anim: 'point' })],
  topics: [
    { label: 'The Pirate King is great and also tall.', lines: [L('pip', 'Correct! You may pass! Also you may give me a coin! It\'s a tax!', { mood: 'happy', anim: 'cheer' })], do: 'pay:1' },
    { label: 'I knew a real Pirate King once.', lines: [L('pip', 'NO YOU DIDN\'T. ...Did you? Was he tall? Did he punch the sea?', { mood: 'surprised' }), L('pip', 'I bet he did. I BET HE DID!', { mood: 'happy', anim: 'cheer' })] },
    { label: 'Goodbye.', end: true },
  ],
};
const SOLLY: NpcDef = {
  id: 'solly', name: 'Squeezebox Solly', title: 'busker', island: 'port_brindle', color: '#8ae8d8',
  look: { seed: 2468, race: 'gillfolk', patch: { outfit: 'vest', colors: ['#7a3f8a', '#e3c35a', '#2f2a3a'], hat: 'cap' } },
  personality: 'hyper', role: 'busker',
  routine: [{ from: 9, to: 17, at: 'plaza', anim: 'dance' }, { from: 17, to: 2, at: 'tavern', anim: 'dance' }, { from: 2, to: 9, at: 'offstage' }],
  barks: {
    day: ['~ Oh the giant laughed and the giant died, and we all moved in on his left side ~', '~ Forty-one ribs and a lighthouse nose, where the Brindle wind blows, the Brindle wind blows ~'],
    night: ['~ Drink to the Rib and drink to the tide, drink to the fellow who laughed till he died ~'],
  },
  greet: [L('solly', 'A tip for a tune, captain? Or a tune for a tip? I take both. I take most things.', { mood: 'happy', anim: 'bow' })],
  topics: [
    { label: 'Tip a gold coin.', if: 'gold>=1', do: 'pay:1', lines: [L('solly', 'A patron of the arts! I\'ll write you a verse. It will rhyme with "biscuit". Badly.', { mood: 'happy', anim: 'bow' })] },
    { label: 'Goodbye.', end: true },
  ],
};

export const NPCS: Record<string, NpcDef> = Object.fromEntries([WAKE, GULLET, FENNICK, DIMSY, BRASK, HADDIE, MOSS, LUCETTE, PIKE, JACK, TAMSIN, KNUCKLES, PIP, SOLLY].map((n) => [n.id, n]));
export const NPCS_ON = (island: string) => Object.values(NPCS).filter((n) => n.island === island);

// ------------------------------------------------------------------------------------------------ talking your way out
/** 'wit:<npc>' checks: captain wit (+ the sharpest crew tongue, renown) against dc; lines for the attempt and both outcomes */
export interface WitCheck { dc: number; try: DialogueLine[]; win: DialogueLine[]; lose: DialogueLine[] }
export const WIT: Record<string, WitCheck> = {
  knuckles: {
    dc: 6,
    try: [
      L('cap', 'Knuckles. Can I call you Knuckles? You strike me as a man of vision. A man wasted on a toll that small.', { mood: 'grin' }),
      L('cap', 'Twenty gold? From ME? Think bigger. Think... forty. From someone else. Someone over there.', { mood: 'smile', anim: 'point' }),
    ],
    win: [
      L('knuckles', '...Vision.', { mood: 'think', wait: 1.2 }),
      L('knuckles', 'Nobody ever said I had vision. Go on, Captain Fancy. Toll\'s waived. Tell no one I had a feeling.', { mood: 'sad', anim: 'shrug' }),
    ],
    lose: [L('knuckles', 'I\'ve got vision. I can see you on the ground. BRINE BOYS!', { mood: 'angry', anim: 'point' })],
  },
};

// ------------------------------------------------------------------------------------------------ the crowd
/** per island: how many anonymous townsfolk, where they hang about by hour, their seed range */
export interface CrowdDef { count: number; seed: number; day: SiteId[]; night: SiteId[]; races?: RaceId[] }
export const CROWDS: Record<string, CrowdDef> = {
  port_brindle: { count: 14, seed: 500, day: ['plaza', 'plaza', 'market', 'dock', 'shipyard', 'board', 'homes'], night: ['tavern', 'tavern', 'tavern', 'plaza', 'homes'] },
};
/** anonymous townsfolk barks: picked by time of day / weather / your bounty */
export const TOWN_BARKS = {
  day: [
    'Mind the laundry lines, they\'re tied to the ribs.', 'Fish! Fish! Has anyone seen my fish?', 'Morning! Or afternoon. Who keeps track.',
    'My cousin says the giant still chuckles when it storms.', 'Don\'t buy the snapjaw kebabs. Trust me.', 'That gull stole my hat. That gull has a hat now.',
    'Another day in the ribs!', 'Tide\'s good for sailing. My back\'s not.', 'Fennick stamped my dog. The dog is now "approved".',
  ],
  night: ['Is it last orders yet? It\'s never last orders.', 'The ribs creak at night. Like they\'re still laughing.', 'Who keeps singing about biscuits?', 'Hic.'],
  rain: ['Rain again. The ribs leak. The ribs always leak.', 'Good weather for ducks. Bad weather for laundry.'],
  bounty: ['That\'s the one from the poster!', 'Ooh, a real wanted captain. Don\'t make eye contact.', 'I\'d turn you in but I\'d have to fill in Fennick\'s forms.'],
  famous: ['It\'s the Biscuit captain! Can I have your autograph? On my fish?', 'My mum says you\'re trouble. Can I join?'],
  dumpling: ['Is that a sheep? Is it on fire? Should it be on fire?', 'Aww, the woolly dragon! Can I pet... it ate my glove.'],
};
/** the crew's lines when the captain dawdles on land (ids = CREW_POOL ids; 'any' = everyone) */
export const PARTY_BARKS: Record<string, string[]> = {
  any: ['Can we get something to eat?', 'I like this place. It smells like adventure. Or fish.', 'Captain, the ship\'s that way. Just saying.'],
  pim: ['The market has REAL saffron. I need to sit down.', 'Nobody touch the snapjaw kebabs.'],
  gorrumble: ['These ribs... they were a kind giant. I can tell.', 'Careful. Small doorways.'],
  shellby: ['Bet I could harpoon that weathervane from here.', 'Smells like home. Home smelled bad too.'],
  bristlebarr: ['A knight must patrol the streets! ...Is there a street knight job?'],
  kestrel: ['The ribs are good for climbing. Don\'t ask how I know.'],
  tinny: ['Ambient humidity: rude.', 'Scanning for medical emergencies. Found: your posture.'],
  mags: ['Wallets here are SO easy. I mean. Hello. Nice town.'],
  noor: ['Good sightlines from the ribs. Just observing.'],
  dumpling: ['Mrrp?', 'Hnnf. *sniffs everything*', '*burps a small, apologetic flame*'],
};

// ------------------------------------------------------------------------------------------------ street-fight foes
// Registered into the shared FOES table so startBattle() can spawn them; their looks match the NPC seeds exactly.
const TOUGH_BARKS = {
  aggro: ['Brine Boys, get \'im!', 'Your coat\'s mine!', 'Teeth or gold, captain!'],
  hurt: ['Ow! Me nose!', 'Not the face, I\'m courting!'],
  flee: ['Run for it!', 'I\'ve got a thing! A thing I have to be at!'],
  down: ['...I\'ll tell me mum.', 'Ugh. Worth it.'],
};
export const TOWN_FOES: Record<string, FoeDef> = {
  brine_knuckles: { id: 'brine_knuckles', name: 'Knuckles Morrow', title: 'the Brine Boys', race: 'giant', body: { gen: 'towns', seed: 1717, weapon: 'fists' }, role: 'brute', hp: 240, dmg: 18, knockResist: 0.8, skills: ['slam'], bounty: 60, gold: 35, xp: 30, morale: 90, barks: { aggro: ['Knuckles is gonna KNUCKLE you!'], hurt: ['That tickled. Who taught you to tickle?'], down: ['Knuckles... is... napping...'] } },
  brine_boy: { id: 'brine_boy', name: 'Brine Boy', body: { gen: 'towns', seed: 1801, weapon: 'knives' }, role: 'skirmisher', hp: 60, dmg: 6, speed: 4.4, bounty: 10, gold: 8, xp: 8, morale: 40, barks: TOUGH_BARKS },
  brine_bruiser: { id: 'brine_bruiser', name: 'Brine Boy', body: { gen: 'towns', seed: 1802, weapon: 'pan' }, role: 'brawler', hp: 80, dmg: 8, bounty: 10, gold: 8, xp: 8, morale: 45, barks: TOUGH_BARKS },
  brask_smith: { id: 'brask_smith', name: 'Brask Ironwhistle', title: 'Arms & Armour', race: 'beastkin', body: { gen: 'towns', seed: 5150, weapon: 'anchor' }, role: 'brute', hp: 260, dmg: 16, armor: 0.2, knockResist: 0.7, skills: ['charge'], bounty: 40, gold: 0, xp: 35, morale: 100, minHp: 1, barks: { aggro: ['Brask will straighten YOUR tusks!'], hurt: ['Hnf.'], down: ['...Fine. Good swing. Still crooked.'] } },
  brindle_bluecoat: { id: 'brindle_bluecoat', name: 'Cpl. Tamsin Reed', title: 'Azure Admiralty', body: { preset: 'marine2' }, role: 'officer', hp: 150, dmg: 12, bounty: 120, gold: 30, xp: 25, morale: 90, barks: { aggro: ['In the name of the Admiralty!'], hurt: ['That\'s assaulting an officer!'], down: ['Report... this...'] } },
};
/** the gang that comes with each leader */
export const FOE_GANGS: Record<string, { foe: string; n?: number }[]> = {
  brine_knuckles: [{ foe: 'brine_knuckles' }, { foe: 'brine_boy', n: 2 }, { foe: 'brine_bruiser' }],
  brask_smith: [{ foe: 'brask_smith' }],
  brindle_bluecoat: [{ foe: 'brindle_bluecoat' }, { foe: 'marine_cutlass', n: 2 }, { foe: 'marine_rifleman' }],
};

// ------------------------------------------------------------------------------------------------ island flavour
export interface LandDef {
  /** gameplay camera yaw on arrival (rad; 0 = looking north from the south) */
  yaw: number;
  music: { day: string; night: string };
  ambience: { day: [string, number][]; night: [string, number][] };
  /** where the poster board / save shrine is (site id) */
  save?: SiteId;
  /** location subtitle per site for the HUD plate */
  areas?: Record<SiteId, string>;
}
export const LANDS: Record<string, LandDef> = {
  mercy_rock: { yaw: 0.25, music: { day: 'sea_calm', night: 'night' }, ambience: { day: [['waves_shore', 0.55], ['birds', 0.4], ['wind', 0.2]], night: [['waves_shore', 0.5], ['night', 0.5]] }, save: 'shrine',
    areas: { dock: 'the cove pier', porch: 'Grandpa\'s shack', garden: 'the turnip garden', shrine: 'Lighthouse Shrine', clearing: 'the old practice yard' } },
  port_brindle: { yaw: 0, music: { day: 'port_town', night: 'night' }, ambience: { day: [['waves_shore', 0.4], ['market', 0.55], ['birds', 0.25]], night: [['waves_shore', 0.4], ['night', 0.35], ['crowd', 0.0]] }, save: 'shrine',
    areas: { dock: 'Rib Pier', plaza: 'Breastbone Market', tavern: 'the Laughing Rib', shipyard: 'Keelhook\'s Slip', board: 'Harbour Office', shrine: 'Harbour Shrine', blackmarket: 'the Underbelly' } },
};
export const LAND_DEFAULT: LandDef = { yaw: 0, music: { day: 'sea_adventure', night: 'night' }, ambience: { day: [['waves_shore', 0.5], ['birds', 0.35]], night: [['waves_shore', 0.45], ['night', 0.45]] } };

// ------------------------------------------------------------------------------------------------ registration
for (const n of Object.values(NPCS)) if (!SPEAKERS[n.id]) SPEAKERS[n.id] = { name: n.name, color: n.color };
for (const [id, f] of Object.entries(TOWN_FOES)) if (!FOES[id]) FOES[id] = f;
// Mercy Rock's turnips (Grandpa's garden): a food item the shops take
if (!ITEMS.turnip) ITEMS.turnip = { id: 'turnip', name: 'Mercy Turnip', kind: 'food', value: 3, desc: 'Grandpa Wake grows them out of spite. Bruises like a tax collector.', icon: 'food', effect: { food: 1, morale: 1 } };
