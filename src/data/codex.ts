// The Codex: what the Ledger's ink remembers of the Wide Brine. Entries are drawn from the content tables (races,
// crew, animals, islands, items, story) plus handcrafted lore for factions and legends. Unlocks are permanent
// (meta.codex, via core/state unlockCodex) and use one id scheme:
//   race:<RaceId>  crew:<crew template id>  creature:<animal id>  island:<island id>  faction:<id>  item:<item id>  legend:<id>
// syncCodex(G) unlocks what a run has met (its crew and their races, companions, discovered islands, carried items).
import type { CharLook, RaceId, RunState } from './types';
import { RACES } from './races';
import { CREW_POOL } from './crew';
import { ANIMALS } from './animals';
import { ISLANDS } from './islands';
import { ITEMS } from './items';
import { meta, unlockCodex } from '../core/state';
import { randomTownsfolk, GRANDPA_WAKE, ROOK_MARROWBY, HESPER_VANE, ARENA_FIGHTERS } from '../chars/presets';

export type CodexCat = 'races' | 'crew' | 'creatures' | 'islands' | 'factions' | 'items' | 'legends';
/** what stands in the entry's diorama */
export type CodexShow =
  | { kind: 'char'; look: CharLook; anim?: string; personality?: string }
  | { kind: 'creature'; id: string; anim?: string }
  | { kind: 'model'; name: string; h: number; tint?: string; metal?: number }
  | { kind: 'ledger' };
export interface CodexEntry {
  id: string; cat: CodexCat; name: string;
  /** epithet / species / kind line under the name */
  title: string;
  /** lore paragraphs (the ink's voice) */
  lore: string[];
  /** label / value rows */
  facts: [string, string][];
  show: CodexShow;
  /** known from the first page */
  starter?: boolean;
}

export const CODEX_CATS: { id: CodexCat; name: string; blurb: string }[] = [
  { id: 'races', name: 'Races', blurb: 'The peoples of the Wide Brine' },
  { id: 'crew', name: 'Crew', blurb: 'Those who signed on, and why' },
  { id: 'creatures', name: 'Creatures', blurb: 'Beasts of the Cradle Shoals' },
  { id: 'islands', name: 'Islands', blurb: 'Rocks with opinions' },
  { id: 'factions', name: 'Factions', blurb: 'Flags, guilds and grudges' },
  { id: 'items', name: 'Items', blurb: 'What sailors carry, and what carries them' },
  { id: 'legends', name: 'Legends', blurb: 'What the ink will not forget' },
];

// ---------------------------------------------------------------------------------------------------- races
const RACE_SEED: Record<RaceId, number> = { human: 4, gillfolk: 11, beastkin: 23, giant: 31, skyborn: 47, cogborn: 52 } as Record<RaceId, number>;
const RACE_LINE: Partial<Record<RaceId, string>> = {
  human: 'The Ledger holds more human pages than any other kind. They die often, and they always ask to go back.',
  gillfolk: 'Their debts are written in pearl, not ink. The Ledger King accepts both. He prefers ink; pearls roll.',
  beastkin: 'Every clan swears its ancestor was the first to bite a storm. None of them can prove it, which is the point.',
  giant: 'A giant\'s page takes three sheets and a long afternoon. The King has never once complained about the length.',
  skyborn: 'They left their ruins to the moss and their feathers to the wind. The stone faces at Mossjaw still look up for them.',
  cogborn: 'Nobody built the first cogborn. Ask one and it will tell you, very patiently, that nobody built you either.',
};
const races: CodexEntry[] = (Object.keys(RACES) as RaceId[]).map((id) => {
  const r = RACES[id];
  return {
    id: 'race:' + id, cat: 'races', name: r.plural, title: r.name,
    lore: [r.blurb, r.body, `${r.culture} ${r.architecture}`, RACE_LINE[id] ?? ''].filter(Boolean),
    facts: [['Moves', r.movement], ['Carries', r.equipment], ['Gift', `${r.ability.name}. ${r.ability.desc}`], ['Flaw', `${r.weakness.name}. ${r.weakness.desc}`]],
    show: { kind: 'char', look: randomTownsfolk(RACE_SEED[id] ?? 3, id), anim: 'idle' },
    starter: id === 'human',
  };
});

// ---------------------------------------------------------------------------------------------------- crew
const crew: CodexEntry[] = CREW_POOL.map((c) => ({
  id: 'crew:' + c.id, cat: 'crew', name: c.name, title: c.title,
  lore: [c.bio, c.personality, `Dreams of: ${c.dream}`, `Fears: ${c.fear}`],
  facts: [['Race', RACES[c.race]?.name ?? c.race], ['Post', cap(c.job)], ['In a fight', cap(c.role)], ['Says', `"${c.barks.hire}"`]],
  show: { kind: 'char', look: c.look, anim: 'idle' },
}));

// ---------------------------------------------------------------------------------------------------- creatures
const CREATURE_LINE: Record<string, string> = {
  woolwyrm: 'One of them sleeps at the foot of Grandpa Wake\'s bed and answers to Dumpling. When he belches, the whole shack warms up and the curtains need replacing.',
  crabbit: 'A crabbit nest is lined with every button that ever went missing in Port Brindle. The tailors pay finders a copper a button, and lose fingers at the going rate.',
  bellowhog: 'Becalmed captains rent them by the hour. The hog does the work; the captain does the apologising to whoever stands downwind.',
  lanternray: 'Old sailors hang a lamp at the stern on still nights, hoping a lanternray will follow them home. Young sailors hang two and get followed by a lot more.',
  barnacow: 'Barnacow milk keeps for a month at sea and tastes like the tide came in through your nose. Gillfolk children drink it by the bucket.',
  gulliath: 'The lighthouse at Mercy Rock was dark for a week once. Grandpa Wake went up the cliff with a frying pan. The lamp came back. The gulliath did not mention it again.',
  puffgrouse: 'Startle a meadow and the whole field rises into the sky like a bag of thrown laundry. Cooks wait underneath with nets and patience.',
  snapjaw: 'The dockside vendors swear it is perfectly safe to eat. The dockside vendors are, without exception, missing a finger.',
};
const creatures: CodexEntry[] = Object.values(ANIMALS).map((a) => ({
  id: 'creature:' + a.id, cat: 'creatures', name: a.name, title: a.species,
  lore: [a.desc, a.personality, CREATURE_LINE[a.id] ?? ''].filter(Boolean),
  facts: [['Found', a.habitat], ['Strange', a.feature], ['Temper', a.temper >= 70 ? 'Vicious' : a.temper >= 35 ? 'Touchy' : 'Mild']],
  show: { kind: 'creature', id: a.id, anim: 'idle' },
  starter: a.id === 'woolwyrm',
}));

// ---------------------------------------------------------------------------------------------------- islands
const ISLAND_SHOW: Record<string, CodexShow> = {
  mercy_rock: { kind: 'model', name: 'lantern', h: 0.9 },
  port_brindle: { kind: 'model', name: 'barrel', h: 0.85 },
  clawhold: { kind: 'model', name: 'conch', h: 0.55 },
  mossjaw: { kind: 'model', name: 'statue', h: 1.0 },
  furrowback: { kind: 'model', name: 'statue_whale', h: 0.55 },
  bluecoat_watch: { kind: 'model', name: 'cannon', h: 0.6 },
  gull_spit: { kind: 'model', name: 'chest', h: 0.55 },
  wreck_reef: { kind: 'model', name: 'anchor', h: 0.9 },
};
const ISLAND_LINE: Record<string, string> = {
  mercy_rock: 'The lighthouse keeper is ninety, naps on the stairs, and has never once let the lamp go out. Ships that pass at night swear the light leans toward them.',
  port_brindle: 'The sea-giant\'s last laugh is still stuck somewhere in the ribs; on windy nights the whole town hums along. Rent is cheaper in the lower ribs, where it echoes.',
  clawhold: 'The crowd sits where the crab kept its lunch. The champions sleep where it kept its grudges. On fight nights the shell rings like a bell.',
  mossjaw: 'Skyborn pilgrims still come to the Feather Shrine, leave one feather each, and go without a word. The moss has started keeping them.',
  furrowback: 'Twice a year the whole island rolls over in its sleep. The animals know when; they all lie down an hour before. Visitors learn to lie down when the animals do.',
  bluecoat_watch: 'Every cannon has a name, a polish rota and a logbook. The logbooks are mostly about lunch. The Admiralty considers this good discipline.',
  gull_spit: 'Locals dig at the X twice a year and find a different X underneath. Some say the sandbar is buried treasure that is burying itself deeper out of spite.',
  wreck_reef: 'Three hulls, one reef, no survivors who will talk about it. The cargo nets still move at low tide. Something is still unloading.',
};
const KIND_NAME: Record<string, string> = { tutorial: 'Haven', town: 'Port town', arena: 'Arena', ruins: 'Ruins', wild: 'Wilds', fort: 'Admiralty fort', secret: 'Secret' };
const islands: CodexEntry[] = ISLANDS.map((i) => ({
  id: 'island:' + i.id, cat: 'islands', name: i.name, title: KIND_NAME[i.kind] ?? cap(i.kind),
  lore: [i.blurb, ISLAND_LINE[i.id] ?? ''].filter(Boolean),
  facts: [['Danger', i.danger <= 0 ? 'None (mostly)' : '*'.repeat(i.danger)], ...(i.saveZone ? [['Shrine', i.saveZone] as [string, string]] : []), ...(i.services?.length ? [['Trade', i.services.slice(0, 5).map(cap).join(', ')] as [string, string]] : [])],
  show: ISLAND_SHOW[i.id] ?? { kind: 'model', name: 'compass', h: 0.4 },
  starter: i.id === 'mercy_rock',
}));

// ---------------------------------------------------------------------------------------------------- factions
const factions: CodexEntry[] = [
  {
    id: 'faction:admiralty', cat: 'factions', name: 'The Azure Admiralty', title: 'the Bluecoats',
    lore: [
      'White walls, blue flags, and a rule book thicker than a frigate\'s hull. The Admiralty keeps the shipping lanes of the Cradle Shoals "orderly", which mostly means taxed.',
      'Bounties in the Wide Brine are posted by the Admiralty and paid in Admiralty gold. A pirate\'s worth is decided in a warm office by someone who has never been seasick.',
      'Lieutenant Hesper Vane is the youngest officer ever to make the Watch\'s wall of honour. She is tidy, fearless and fair, and she has started keeping a private file on a certain dinghy.',
    ],
    facts: [['Seat', 'Bluecoat Watch'], ['Colours', 'White and azure'], ['Known for', 'Paperwork, broadsides, lunch'], ['Wants', 'Your face on a poster']],
    show: { kind: 'char', look: HESPER_VANE, anim: 'idle', personality: 'guard' }, starter: true,
  },
  {
    id: 'faction:magpies', cat: 'factions', name: 'The Magpie\'s Due', title: 'Captain Rook Marrowby\'s crew',
    lore: [
      'Captain Rook Marrowby, the Gilded Gull, is a crow of the beastkin with a gold-leafed beak and a reputation he polishes nightly. He collects shiny things, compliments and other people\'s ships.',
      'His crew are well paid, well dressed and terribly bored. They have heard the story of the beak more times than the beak has been gilded.',
      'Rook has decided you are his rival. Nobody asked you. Nobody ever asks the rival.',
    ],
    facts: [['Ship', 'The Magpie\'s Due'], ['Captain', 'Rook Marrowby'], ['Known for', 'Theft with flair'], ['Wants', 'To be admired by you, specifically']],
    show: { kind: 'char', look: ROOK_MARROWBY, anim: 'idle', personality: 'proud' },
  },
  {
    id: 'faction:clawhold', cat: 'factions', name: 'The Clawhold Pit', title: 'arena fighters',
    lore: [
      'Inside the crab shell the rules are simple: two go in, the crowd decides, the shell rings. Champions are paid in gold, cheers and a chair nobody else may sit in.',
      'Brakka the Wall has held the chair for three seasons. He has not lost a fight. He has also not lost an argument, mostly because nobody starts one.',
    ],
    facts: [['Seat', 'Clawhold'], ['Champion', 'Brakka the Wall'], ['Known for', 'Fights, wagers, crab-shell acoustics'], ['Wants', 'A fight worth the ticket']],
    show: { kind: 'char', look: ARENA_FIGHTERS.brakka.look, anim: 'idle', personality: 'feral' },
  },
  {
    id: 'faction:brindle', cat: 'factions', name: 'The Brindle Guilds', title: 'shipwrights, cooks and smugglers',
    lore: [
      'Port Brindle is run by twelve guilds and one very old harbourmaster who has outlived nine guild masters out of spite. Charters are written on sailcloth so they can be patched.',
      'If it floats, a guild will fix it. If it sinks, a guild will salvage it. If it was never yours to begin with, there is a guild for that too; ask at the back of the tavern.',
    ],
    facts: [['Seat', 'Port Brindle'], ['Known for', 'Ships, food, black markets'], ['Wants', 'Your gold, fairly or otherwise']],
    show: { kind: 'char', look: randomTownsfolk(77, 'human'), anim: 'idle' },
  },
  {
    id: 'faction:reef_courts', cat: 'factions', name: 'The Reef Courts', title: 'gillfolk song-law',
    lore: [
      'Gillfolk law is sung, not written, so it can never be lost and never quite be quoted. Trials last until the tide turns; the verdict is whatever the tide agrees with.',
      'Dry-landers who owe the Courts a debt find pearls missing from their pockets and tide pools in their boots. The Courts call this "correspondence".',
    ],
    facts: [['Seat', 'The reef cities'], ['Known for', 'Song-law, pearl debts'], ['Wants', 'The tide to be listened to']],
    show: { kind: 'char', look: ARENA_FIGHTERS.twinfin.look, anim: 'idle', personality: 'sly' },
  },
];

// ---------------------------------------------------------------------------------------------------- items
const ITEM_SHOW: Record<string, CodexShow & { kind: 'model' }> = {
  pickled_eggs: { kind: 'model', name: 'pot_enamel', h: 0.32 },
  lamp_oil: { kind: 'model', name: 'oil_lamp', h: 0.42 },
  ledger_ink: { kind: 'model', name: 'bottles', h: 0.36 },
  grog: { kind: 'model', name: 'barrel', h: 0.7 },
  pearls: { kind: 'model', name: 'conch', h: 0.3 },
  spice: { kind: 'model', name: 'basket', h: 0.4 },
  feast: { kind: 'model', name: 'goblets', h: 0.3 },
  gold_idol: { kind: 'model', name: 'statue', h: 0.62, tint: '#d9a441', metal: 0.85 },
  island_fruit: { kind: 'model', name: 'apple', h: 0.16 },
  coffee: { kind: 'model', name: 'tea_set', h: 0.22 },
};
const ITEM_LINE: Record<string, string> = {
  pickled_eggs: 'Grandpa Wake keeps a jar under the bed, one in the lighthouse and one, allegedly, inside a cannon. Nobody has checked the cannon.',
  lamp_oil: 'Burns clean, smells of fish. Lanternrays follow a ship carrying it the way gulls follow a bakery.',
  ledger_ink: 'It crawls back into the bottle when spilled. Pour it on a torn page and it stitches the edges, slowly, humming. The King gives it as change and takes it as interest.',
  grog: 'Water, rum, lime, and whatever was in the barrel before. Crews will forgive a captain almost anything except running out.',
  pearls: 'Gillfolk money. Each pearl is a promise sung into an oyster. Spending one in a dry-land shop is legal and considered extremely rude.',
  spice: 'Grown on the warm side of the Shoals, worth its weight in silver on the cold side. Sneezing in the hold is a firing offence.',
  feast: 'Six courses, one table, everyone on the crew stops arguing for an hour. The single most powerful weapon in Port Brindle.',
  gold_idol: 'Taken from the Feather Shrine more times than anyone can count. It is always back on its plinth the next morning. Nobody knows who returns it.',
  island_fruit: 'Sunfruit keeps the teeth in, the gums pink and the mood above water. The skin is bitter; the crew eats it anyway, on a dare.',
  coffee: 'Black Bean from the jungle terraces. A cup will keep a lookout awake through a storm and a cook awake through the following week.',
};
const items: CodexEntry[] = Object.keys(ITEM_SHOW).filter((id) => ITEMS[id]).map((id) => {
  const it = ITEMS[id];
  return {
    id: 'item:' + id, cat: 'items', name: it.name, title: cap(it.kind),
    lore: [it.desc, ITEM_LINE[id] ?? ''].filter(Boolean),
    facts: [['Kind', cap(it.kind)], ['Worth', `${it.value} G`], ...(it.effect ? [['Effect', Object.entries(it.effect).map(([k, v]) => `${cap(k)} +${v}`).join(', ')] as [string, string]] : [])],
    show: ITEM_SHOW[id], starter: id === 'pickled_eggs',
  };
});

// ---------------------------------------------------------------------------------------------------- legends
const legends: CodexEntry[] = [
  {
    id: 'legend:ledger_king', cat: 'legends', name: 'The Ledger King', title: 'he who keeps the pages',
    lore: [
      'He sits atop the Ledgerstone, a cube of black rock older than the sea, bound in roots that were already old when the first ship floated. He is not a man. He is the shape a man leaves when the world is cut out around him: a hole of black that drinks the lantern light, edges fraying like ink dropped in water, faint pale lines drifting deep inside it like a ledger seen through the sea. Two flat pale eyes. He writes. He has always been writing.',
      'Every captain who dies on the Wide Brine wakes on his stone. He offers them a page of their own story, tears it, and sends them back to it. He asks nothing for this. He simply keeps everything that happened after the tear.',
      'Nobody knows what he does with it all. Grandpa Wake says he has met him four times and owes him nothing, and then changes the subject to pickled eggs.',
      '"Every debt is paid. Every page can be torn."',
    ],
    facts: [['Seat', 'The Ledgerstone'], ['Keeps', 'Every page, every debt'], ['Takes', 'Whatever came after']],
    show: { kind: 'ledger' }, starter: true,
  },
  {
    id: 'legend:grandpa_wake', cat: 'legends', name: 'Ambrose Greywake', title: '"Grandpa Wake", the Last Saltcrown',
    lore: [
      'Forty years ago he wore the Saltcrown and the whole Wide Brine sailed by his leave. Then he put it down, walked off the edge of the story and bought a shack on Mercy Rock.',
      'He naps mid-sentence, calls everyone "sprout" and eats pickled eggs at all hours. He is the funniest old man in the Cradle Shoals until the moment he is not: then the sky dims, the sea goes flat as a plate, and somebody, somewhere, apologises.',
      'His fist is called the Tidefist. It carries the weight of the sea. He uses it, these days, mostly to open jars.',
    ],
    facts: [['Title', 'The Last Saltcrown'], ['Power', 'Tidefist'], ['Lives', 'Mercy Rock'], ['Owes', 'Nobody. He checked.']],
    show: { kind: 'char', look: GRANDPA_WAKE, anim: 'idle', personality: 'serious' }, starter: true,
  },
  {
    id: 'legend:saltcrown', cat: 'legends', name: 'The Saltcrown', title: 'the crown of the Wide Brine',
    lore: [
      'Not a crown you wear: a crown you are. The sea decides who carries it, and the sea has not decided in forty years. The Admiralty insists the title is abolished. The sea has not read the Admiralty\'s letter.',
      'Every pirate who ever lived has wanted it. Every pirate who ever had it wanted, in the end, to put it down. Ask Grandpa Wake why and he will fall asleep, very convincingly.',
    ],
    facts: [['Last held by', 'Ambrose Greywake'], ['Claimed by', 'Whoever the sea agrees with']],
    show: { kind: 'model', name: 'chest', h: 0.62 },
  },
  {
    id: 'legend:wall_of_weather', cat: 'legends', name: 'The Wall of Weather', title: 'the edge of the Wide Brine',
    lore: [
      'A storm that never ends, standing round the Wide Brine like a fence round a yard. Lightning walks along the top of it. Compasses spin near it and refuse to say why.',
      'Ships that sail in come back with no crew, or with the crew and no ship, or not at all. Once, a ship came back with a crew that was ten years older and would only say: "It is bigger on the other side."',
    ],
    facts: [['Where', 'Beyond the Cradle Shoals, all round'], ['Crossed by', 'Nobody, officially']],
    show: { kind: 'model', name: 'compass', h: 0.3 },
  },
  {
    id: 'legend:wide_brine', cat: 'legends', name: 'The Wide Brine', title: 'the sea, and everything owed to it',
    lore: [
      'All the water there is, ringed by the Wall of Weather. Islands drift on it like crumbs on a tablecloth, and every one of them has a grudge, a shrine, or a monster, usually all three.',
      'The Cradle Shoals are the shallow, kindly end of it, which is to say only about half of the things in them want to eat you.',
    ],
    facts: [['Ringed by', 'The Wall of Weather'], ['Currency', 'Gold (G), pearls, favours'], ['Ruled by', 'Nobody, since the Saltcrown']],
    show: { kind: 'model', name: 'anchor', h: 0.95 },
  },
];

export const CODEX: CodexEntry[] = [...races, ...crew, ...creatures, ...islands, ...factions, ...items, ...legends];
export const CODEX_BY_ID: Record<string, CodexEntry> = Object.fromEntries(CODEX.map((e) => [e.id, e]));

/** is this entry known (starter, or unlocked in meta.codex)? */
export function codexKnown(id: string): boolean { return !!CODEX_BY_ID[id]?.starter || meta.codex.includes(id); }

/** unlock what a run has met: its people and their races, companions, islands seen, things carried. Returns new ids. */
export function syncCodex(run: RunState | null | undefined): string[] {
  if (!run) return [];
  const ids = new Set<string>();
  for (const c of [run.captain, ...(run.crew ?? [])]) {
    if (!c) continue;
    if (c.race) ids.add('race:' + c.race);
    if (CODEX_BY_ID['crew:' + c.id]) ids.add('crew:' + c.id);
  }
  for (const a of run.companions ?? []) ids.add('creature:' + a.def);
  for (const i of run.discovered ?? []) ids.add('island:' + i);
  if (run.location?.kind === 'island') ids.add('island:' + run.location.id);
  for (const s of [...(run.inventory ?? []), ...(run.cargo ?? [])]) ids.add('item:' + s.id);
  if ((run.stats?.rewinds ?? 0) > 0) ids.add('legend:ledger_king');
  const fresh: string[] = [];
  for (const id of ids) if (CODEX_BY_ID[id] && !CODEX_BY_ID[id].starter && !meta.codex.includes(id)) { unlockCodex(id); fresh.push(id); }
  return fresh;
}

function cap(s: string) { return s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : s; }
