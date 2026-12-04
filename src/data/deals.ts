// The deals board: contracts pinned in port. Deliver cargo, hunt a bounty, smuggle, escort a merchant.
// Accepted deals live in G.deals ({ id, with, terms, dueDay }); their details in the land state (src/land/state.ts).
// Turn-in: arriving at the target island on foot (island mode) or winning the named fight. The SAIL agent may read
// G.deals for 'escort:' / 'smuggle:' ids (escort ship to spawn, Bluecoat inspections) - see src/land/README.md.

export type DealKind = 'deliver' | 'bounty' | 'smuggle' | 'escort';
export interface DealTemplate {
  id: string; kind: DealKind; title: string;
  /** who posted it (shown as the seal) */
  client: string;
  /** island it is posted on, island it finishes at ('here' = the board's island) */
  from: string; to: string;
  /** cargo you carry (added to G.cargo on accept, taken on delivery) */
  cargo?: { item: string; qty: number };
  /** bounty target: a fight on foot (site + foe gang leader) */
  target?: { foe: string; site: string; hours?: [number, number]; name: string };
  days: number;
  reward: { gold: number; bounty?: number; renown?: number; items?: { id: string; qty: number }[] };
  /** what happens if you fail (late / caught) */
  fail: { gold?: number; bounty?: number; relation?: number; text: string };
  /** board text: {to} {qty} {item} {days} {reward} */
  text: string;
  /** needs: 'bounty>=<n>' 'night' etc. */
  if?: string;
}

export const DEALS: DealTemplate[] = [
  { id: 'grog_claw', kind: 'deliver', title: 'Thirsty Crab', client: 'The Laughing Rib', from: 'port_brindle', to: 'clawhold', cargo: { item: 'grog', qty: 3 }, days: 4,
    reward: { gold: 140, renown: 2 }, fail: { relation: -8, text: 'Mother Gullet will remember this. Mother Gullet remembers everything.' },
    text: 'Three barrels of grog to the Clawhold pit-master. The crowd gets ugly when it gets sober. {days} days.' },
  { id: 'spice_brindle', kind: 'deliver', title: 'Spice for the Ribs', client: 'Pocket Provisions', from: 'furrowback', to: 'port_brindle', cargo: { item: 'spice', qty: 4 }, days: 6,
    reward: { gold: 220 }, fail: { relation: -5, text: 'Dimsy cries. Loudly. In public.' },
    text: 'Four sacks of Cradle Spice from Furrowback Key to Dimsy Pocket in Port Brindle. Gently: it sneezes.' },
  { id: 'silk_moss', kind: 'deliver', title: 'Feathers and Thread', client: 'Sabledrop & Thread', from: 'port_brindle', to: 'mossjaw', cargo: { item: 'silk', qty: 2 }, days: 5,
    reward: { gold: 180, items: [{ id: 'lucky_coin', qty: 1 }] }, fail: { relation: -6, text: 'Lucette sends a very elegant, very cutting letter.' },
    text: 'Two bolts of skyborn silk, returned to the shrine at Mossjaw. Lucette says the moths there are "family".' },
  { id: 'hunt_knuckles', kind: 'bounty', title: 'Discourage the Brine Boys', client: 'Harbour Office (off the record)', from: 'port_brindle', to: 'port_brindle', days: 3,
    target: { foe: 'brine_knuckles', site: 'alley', hours: [19, 3], name: 'Knuckles Morrow' },
    reward: { gold: 160, bounty: 40, renown: 3 }, fail: { relation: -4, text: 'Fennick files a complaint about you. In triplicate.' },
    text: 'Knuckles Morrow and his Brine Boys block the lane by the Laughing Rib after dark. Discourage them. STAMP.' },
  { id: 'smuggle_powder', kind: 'smuggle', title: 'Quiet Barrels', client: 'a raccoon with no name', from: 'port_brindle', to: 'wreck_reef', cargo: { item: 'powder', qty: 4 }, days: 4,
    reward: { gold: 300, bounty: 120 }, fail: { bounty: 150, text: 'The Bluecoats find the barrels. Your poster gets a new number.' },
    text: 'Four unmarked barrels to Wreckers\' Reef. Don\'t open them. Don\'t sail past the Bluecoat fort. Don\'t ask.', if: 'night' },
  { id: 'smuggle_pearls', kind: 'smuggle', title: 'Pearls in the Biscuits', client: 'a raccoon with no name', from: 'port_brindle', to: 'clawhold', cargo: { item: 'pearls', qty: 2 }, days: 3,
    reward: { gold: 260, bounty: 80 }, fail: { bounty: 120, text: 'A Bluecoat bites a biscuit and finds a pearl. Awkward.' },
    text: 'Two gillfolk pearls baked into hardtack. Deliver to the arena bookie at Clawhold. Do not eat the cargo.', if: 'night' },
  { id: 'escort_albatross', kind: 'escort', title: 'Polite Escort', client: 'The Polite Albatross', from: 'port_brindle', to: 'clawhold', days: 3,
    reward: { gold: 200, renown: 4 }, fail: { relation: -6, text: 'The Albatross is boarded. Its captain writes a very polite complaint.' },
    text: 'The merchant Polite Albatross sails for Clawhold and would like not to be robbed. See her there safely within {days} days.' },
  { id: 'escort_pelican', kind: 'escort', title: 'Plump Cargo', client: 'The Plump Pelican', from: 'port_brindle', to: 'mossjaw', days: 5,
    reward: { gold: 260, renown: 4 }, fail: { relation: -6, text: 'The Pelican limps home without its cargo, or its dignity.' },
    text: 'The Plump Pelican carries lamp oil to Mossjaw. Rook\'s Magpie has been seen near the lanes. Escort her.' , if: 'bounty>=0' },
  { id: 'eggs_mercy', kind: 'deliver', title: 'Eggs for an Old Man', client: 'Pocket Provisions', from: 'port_brindle', to: 'mercy_rock', cargo: { item: 'pickled_eggs', qty: 6 }, days: 5,
    reward: { gold: 70, items: [{ id: 'tonic', qty: 1 }] }, fail: { relation: -2, text: 'Somewhere, an old man is egg-less. The sea feels it.' },
    text: 'A crate of pickled eggs for "the old fellow on Mercy Rock who pays in stories". Dimsy insists.' },
];
export const DEAL = Object.fromEntries(DEALS.map((d) => [d.id, d]));
/** how many deals a board shows at once */
export const BOARD_SIZE = 4;
/** flavour scraps pinned between the real notices (not contracts; just town life). Picked by day. */
export const BOARD_SCRAPS: Record<string, { title: string; text: string; by: string }[]> = {
  port_brindle: [
    { title: 'LOST', text: 'One leg. Wooden. Answers to "Gerald". Last seen walking off on its own.', by: 'a man on a stool' },
    { title: 'FOR SALE', text: 'Parrot. Knows four words. Three of them are rude. The fourth is "sale".', by: 'enquire at the Rib' },
    { title: 'NOTICE', text: 'The Harbour Office will be closed for lunch from 11 until it is finished.', by: 'F. Blight, Harbourmaster (Certified)' },
    { title: 'WANTED', text: 'Someone to tell my husband the sea-giant ribs are NOT a ladder.', by: 'Mrs. Ottery' },
    { title: 'CHOIR', text: 'Shanty practice Tuesdays. Bring a voice. Or a bucket, if you have no voice.', by: 'Squeezebox Solly' },
    { title: 'REWARD', text: 'For the return of my dignity. Lost at the Laughing Rib, Tuesday night.', by: 'anonymous (Brask)' },
  ],
};
