// CARDS public API (see README.md). Combat's Battle.start() imports this file lazily and calls createHand(host, { camera }).
export { createCardHand, createCardHand as createHand } from './hand';
export { cardMesh, Card } from './card';
export { deckView } from './deck';
export { overlay, PORTAL_LAYER } from './overlay';
export { acquireArt, setArtBudget } from './art';
export { STYLE, TYPES, preloadTypes } from './assets';
export type { CardHost, CardHand, HandOpts, CardTarget, CardUnit, CardWhy, CardMeshOpts, DeckView, DeckViewOpts } from './types';
